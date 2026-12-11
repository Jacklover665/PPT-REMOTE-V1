import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, Image, Pressable, FlatList, ScrollView, StyleSheet,
  PermissionsAndroid, Platform, StatusBar, ActivityIndicator, Alert, Vibration,
} from 'react-native';
import { useKeepAwake } from 'expo-keep-awake';
import RNBluetoothClassic from 'react-native-bluetooth-classic';

const C = { bg: '#12161C', panel: '#1B212A', line: '#2A3340', text: '#F2EFE9', muted: '#8B95A3', accent: '#5CC8FF', live: '#FF4D4D' };

async function askPermissions() {
  if (Platform.OS !== 'android') return true;
  const list = Platform.Version >= 31
    ? [PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT, PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN]
    : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
  const res = await PermissionsAndroid.requestMultiple(list);
  return list.every((p) => res[p] === PermissionsAndroid.RESULTS.GRANTED);
}

const fmt = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

function Remote({ state, imgs, send, onQuit }) {
  useKeepAwake();
  const [secs, setSecs] = useState(0);
  const touchX = useRef(0);
  const running = !!(state && state.running);

  useEffect(() => {
    if (!running) { setSecs(0); return undefined; }
    const t = setInterval(() => setSecs((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [running]);

  const go = (cmd) => { Vibration.vibrate(12); send(cmd); };
  const uri = (i) => (i && imgs[String(i)] ? { uri: 'data:image/jpeg;base64,' + imgs[String(i)] } : null);
  const hasSlide = state && state.cur;

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" />
      <View style={s.top}>
        <View style={{ flex: 1 }}>
          <Text style={s.name} numberOfLines={1}>{hasSlide ? state.name : 'Aucune présentation'}</Text>
          {hasSlide && <Text style={s.counter}>{state.cur} / {state.total}</Text>}
        </View>
        {running && (
          <View style={{ alignItems: 'flex-end' }}>
            <View style={s.live}><Text style={s.liveTxt}>EN COURS</Text></View>
            <Text style={s.timer}>{fmt(secs)}</Text>
          </View>
        )}
      </View>

      {!hasSlide && <Text style={s.hint}>Ouvre une présentation dans PowerPoint sur le PC.</Text>}

      {hasSlide && (
        <>
          <View
            style={s.slideBox}
            onTouchStart={(e) => { touchX.current = e.nativeEvent.pageX; }}
            onTouchEnd={(e) => {
              const dx = e.nativeEvent.pageX - touchX.current;
              if (dx < -60) go('next'); else if (dx > 60) go('prev');
            }}
          >
            {uri(state.cur) ? <Image source={uri(state.cur)} style={s.fill} resizeMode="contain" /> : <ActivityIndicator color={C.accent} />}
            {state.black && <View style={s.blackOverlay}><Text style={s.hint}>Écran noir</Text></View>}
          </View>

          <View style={s.midRow}>
            <View style={s.nextCol}>
              <Text style={s.label}>{state.next ? `Suivante · ${state.next}` : 'Dernière diapositive'}</Text>
              <View style={s.nextBox}>
                {state.next
                  ? (uri(state.next) ? <Image source={uri(state.next)} style={s.fill} resizeMode="contain" /> : <ActivityIndicator color={C.muted} />)
                  : <Text style={s.hintSmall}>Fin</Text>}
              </View>
            </View>
            <View style={s.notesCol}>
              <Text style={s.label}>Notes</Text>
              <ScrollView style={s.notes}>
                <Text style={s.notesTxt}>{state.notes ? state.notes : 'Pas de notes pour cette diapositive.'}</Text>
              </ScrollView>
            </View>
          </View>
        </>
      )}

      <View style={s.row}>
        <Pressable style={[s.btn, s.btnSec]} onPress={() => go('prev')}><Text style={s.btnSecTxt}>Précédent</Text></Pressable>
        <Pressable style={[s.btn, s.btnPri]} onPress={() => go('next')}><Text style={s.btnPriTxt}>Suivant</Text></Pressable>
      </View>
      <View style={s.row}>
        <Pressable style={s.ghost} onPress={() => send(running ? 'stop' : 'start')}>
          <Text style={s.ghostTxt}>{running ? 'Arrêter' : 'Démarrer'}</Text>
        </Pressable>
        <Pressable style={[s.ghost, !running && s.disabled]} onPress={() => running && send('black')}><Text style={s.ghostTxt}>Écran noir</Text></Pressable>
        <Pressable style={s.ghost} onPress={() => send('refresh')}><Text style={s.ghostTxt}>Rafraîchir</Text></Pressable>
        <Pressable style={s.ghost} onPress={onQuit}><Text style={s.ghostTxt}>Quitter</Text></Pressable>
      </View>
    </View>
  );
}

export default function App() {
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [device, setDevice] = useState(null);
  const [state, setState] = useState(null);
  const [imgs, setImgs] = useState({});
  const lastVer = useRef(null);
  const subs = useRef([]);
  const devRef = useRef(null);

  const loadDevices = async () => {
    setLoading(true);
    try {
      if (!(await askPermissions())) { setError('Autorise le Bluetooth pour continuer.'); setLoading(false); return; }
      if (!(await RNBluetoothClassic.isBluetoothEnabled())) await RNBluetoothClassic.requestBluetoothEnabled();
      setDevices(await RNBluetoothClassic.getBondedDevices());
    } catch (e) { setError(String(e.message || e)); }
    setLoading(false);
  };
  useEffect(() => { loadDevices(); }, []);

  const cleanup = (msg) => {
    subs.current.forEach((x) => x && x.remove && x.remove());
    subs.current = [];
    devRef.current = null;
    lastVer.current = null;
    setDevice(null); setState(null); setImgs({});
    if (msg) setError(msg);
  };

  const onLine = (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (msg.t === 'img') { setImgs((p) => ({ ...p, [msg.i]: msg.b64 })); return; }
    if (msg.t === 'idle') { setState({ idle: true }); return; }
    if (msg.t === 'state') {
      if (lastVer.current !== msg.ver) { lastVer.current = msg.ver; setImgs({}); }
      setState(msg);
    }
  };

  const connect = async (d) => {
    setLoading(true); setError('');
    try {
      const dev = await RNBluetoothClassic.connectToDevice(d.address, { delimiter: '\n' });
      devRef.current = dev;
      subs.current.push(dev.onDataReceived((e) => onLine(e.data)));
      subs.current.push(RNBluetoothClassic.onDeviceDisconnected(() => cleanup('Connexion perdue avec le PC.')));
      setDevice(dev);
      await dev.write('hello\n');
    } catch (e) {
      cleanup("Connexion impossible. Vérifie que le serveur PC est lancé et que le PC est jumelé.");
    }
    setLoading(false);
  };

  const send = (cmd) => { if (devRef.current) devRef.current.write(cmd + '\n').catch(() => {}); };
  const quit = async () => {
    try { await devRef.current.write('bye\n'); await devRef.current.disconnect(); } catch {}
    cleanup('');
  };

  if (device) return <Remote state={state} imgs={imgs} send={send} onQuit={quit} />;

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" />
      <Text style={s.title}>Choisis ton PC</Text>
      <Text style={s.hint}>Lance d'abord le serveur sur le PC, puis touche son nom.</Text>
      {!!error && <Text style={s.error}>{error}</Text>}
      {loading && <ActivityIndicator color={C.accent} style={{ margin: 16 }} />}
      <FlatList
        data={devices}
        keyExtractor={(d) => d.address}
        ListEmptyComponent={!loading && <Text style={s.hint}>Aucun appareil jumelé. Jumelle ton PC dans les réglages Bluetooth.</Text>}
        renderItem={({ item }) => (
          <Pressable style={s.device} onPress={() => connect(item)}>
            <Text style={s.deviceName}>{item.name || 'Appareil'}</Text>
            <Text style={s.deviceAddr}>{item.address}</Text>
          </Pressable>
        )}
      />
      <Pressable style={[s.ghost, { alignSelf: 'flex-start', marginTop: 12 }]} onPress={loadDevices}>
        <Text style={s.ghostTxt}>Actualiser la liste</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg, paddingTop: 48, paddingHorizontal: 16, paddingBottom: 16 },
  title: { color: C.text, fontSize: 26, fontWeight: '700', marginBottom: 6 },
  hint: { color: C.muted, fontSize: 14, marginVertical: 8 },
  hintSmall: { color: C.muted, fontSize: 12 },
  error: { color: C.live, fontSize: 14, marginVertical: 8 },
  device: { backgroundColor: C.panel, borderRadius: 12, padding: 16, marginTop: 10 },
  deviceName: { color: C.text, fontSize: 17, fontWeight: '600' },
  deviceAddr: { color: C.muted, fontSize: 12, marginTop: 2 },
  top: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  name: { color: C.text, fontSize: 16, fontWeight: '600' },
  counter: { color: C.accent, fontSize: 24, fontWeight: '700' },
  live: { backgroundColor: C.live, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  liveTxt: { color: '#fff', fontSize: 11, fontWeight: '700' },
  timer: { color: C.text, fontSize: 16, marginTop: 4, fontVariant: ['tabular-nums'] },
  slideBox: { aspectRatio: 16 / 9, backgroundColor: '#000', borderRadius: 10, overflow: 'hidden', justifyContent: 'center', alignItems: 'center' },
  fill: { width: '100%', height: '100%' },
  blackOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: '#000C', alignItems: 'center', justifyContent: 'center' },
  midRow: { flex: 1, flexDirection: 'row', gap: 12, marginTop: 10 },
  nextCol: { width: '42%' },
  notesCol: { flex: 1 },
  label: { color: C.muted, fontSize: 13, marginBottom: 6 },
  nextBox: { aspectRatio: 16 / 9, backgroundColor: C.panel, borderRadius: 8, overflow: 'hidden', justifyContent: 'center', alignItems: 'center' },
  notes: { flex: 1, backgroundColor: C.panel, borderRadius: 8, padding: 10 },
  notesTxt: { color: C.text, fontSize: 14, lineHeight: 20 },
  row: { flexDirection: 'row', gap: 10, marginTop: 12 },
  btn: { flex: 1, height: 80, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  btnPri: { flex: 2, backgroundColor: C.accent },
  btnPriTxt: { color: '#0A1218', fontSize: 22, fontWeight: '800' },
  btnSec: { backgroundColor: C.panel },
  btnSecTxt: { color: C.text, fontSize: 17, fontWeight: '600' },
  ghost: { flex: 1, paddingVertical: 11, borderRadius: 10, borderWidth: 1, borderColor: C.line, alignItems: 'center' },
  ghostTxt: { color: C.muted, fontSize: 13 },
  disabled: { opacity: 0.4 },
});
