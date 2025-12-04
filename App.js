// App.js
import React, { useEffect, useState, useCallback } from 'react';
import {
  SafeAreaView,
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  Modal,
  StyleSheet,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Feather, Ionicons } from '@expo/vector-icons';

/* -------------------- Constantes -------------------- */
const KS = {
  NOTES: 'BLOC_NOTAS_NOTES_V1',
  NAME: 'BLOC_NOTAS_NAME_V1',
  THEME: 'BLOC_NOTAS_THEME_V1',
};

// Plantillas / sugerencias base (para sugeridor avanzado)
const BASE_SUGGESTIONS = [
  'Lista de compras',
  'Plan del día',
  'Recordatorio reunión',
  'Idea de proyecto',
  'Tareas urgentes',
  'Resumen rápido',
  'Objetivos de la semana',
  'Notas para la reunión',
  'Lista de tareas',
  'Recordar pagar factura'
];

// Mapeo de palabras clave -> etiquetas
const TAG_MAP = [
  { tag: 'Trabajo', keys: ['reunión','junta','proyecto','cliente','reporte','entrega','agenda'] },
  { tag: 'Compras', keys: ['lista','comprar','mercado','super','supermercado','compras'] },
  { tag: 'Ideas', keys: ['idea','inspiración','borrador','brainstorm','plan'] },
  { tag: 'Salud', keys: ['doctor','cita','salud','medicina'] },
  { tag: 'Estudio', keys: ['tarea','examen','clase','apunte'] },
  { tag: 'Finanzas', keys: ['pago','banco','factura','gasto','presupuesto'] },
  { tag: 'Viaje', keys: ['vuelo','hotel','itinerario','viaje','turismo','transporte'] },
];

/* -------------------- Utils -------------------- */
function normalize(s) {
  return (s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ');
}

function tokenize(text) {
  return normalize(text)
    .split(/\s+/)
    .filter(Boolean);
}

/* Sugeridor simple que combina plantillas, palabras top y tag map */
async function generateSuggestion(desc, notesHistory = []) {
  // tokens
  const words = tokenize(desc);
  // candidate title — prefer top meaningful words else random template
  let title = '';
  if (words.length >= 1) {
    // use first 1-3 words capitalized (but drop very short)
    const filtered = words.filter(w => w.length > 2);
    if (filtered.length) title = filtered.slice(0, 3).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
  }
  if (!title) {
    // fallback random
    title = BASE_SUGGESTIONS[Math.floor(Math.random() * BASE_SUGGESTIONS.length)];
  }

  // suggest tags by matching TAG_MAP keys and also history
  const set = new Set();
  for (const { tag, keys } of TAG_MAP) {
    for (const k of keys) {
      if (words.includes(normalize(k))) { set.add(tag); break; }
    }
  }
  // if nothing found, look into notesHistory words frequency for hints
  if (!set.size && notesHistory && notesHistory.length) {
    // gather frequent words in history
    const freq = {};
    for (const n of notesHistory) {
      for (const w of tokenize(n.title + ' ' + n.desc)) freq[w] = (freq[w] || 0) + 1;
    }
    const sorted = Object.entries(freq).sort((a,b) => b[1]-a[1]).map(([w])=>w);
    for (const { tag, keys } of TAG_MAP) {
      if (keys.some(k => sorted.includes(normalize(k)))) set.add(tag);
    }
  }

  if (!set.size) set.add('General');

  return { title, tags: Array.from(set) };
}

/* -------------------- App -------------------- */
export default function App() {
  const [notes, setNotes] = useState([]); // {id, title, desc, tags, createdAt}
  const [profileName, setProfileName] = useState('');
  const [dark, setDark] = useState(true);

  // modal/editor state
  const [openEditor, setOpenEditor] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [suggestion, setSuggestion] = useState(null); // {title,tags}
  const [notesHistory, setNotesHistory] = useState([]); // for suggestion personalization

  // profile/settings modals
  const [openProfile, setOpenProfile] = useState(false);
  const [openSettings, setOpenSettings] = useState(false);

  // load saved data
  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(KS.NOTES);
        if (raw) {
          const parsed = JSON.parse(raw);
          setNotes(parsed);
          setNotesHistory(parsed);
        }
        const n = await AsyncStorage.getItem(KS.NAME);
        if (n) setProfileName(n);
        const t = await AsyncStorage.getItem(KS.THEME);
        if (t) setDark(t === 'dark');
      } catch (e) { console.log('load', e); }
    })();
  }, []);

  // persist helpers
  const persistNotes = async (list) => {
    try {
      await AsyncStorage.setItem(KS.NOTES, JSON.stringify(list));
      setNotesHistory(list);
    } catch (e) { console.log('persist', e); }
  };

  const persistName = async (name) => {
    try { await AsyncStorage.setItem(KS.NAME, name); }
    catch (e) { console.log('persist name', e); }
  };

  const persistTheme = async (isDark) => {
    try { await AsyncStorage.setItem(KS.THEME, isDark ? 'dark' : 'light'); }
    catch (e) {}
  };

  // open new editor
  const handleNew = () => {
    setEditingId(null);
    setTitle('');
    setDesc('');
    setSuggestion(null);
    setOpenEditor(true);
  };

  // open edit existing
  const handleEdit = (item) => {
    setEditingId(item.id);
    setTitle(item.title);
    setDesc(item.desc);
    setSuggestion({ title: item.title, tags: item.tags || [] });
    setOpenEditor(true);
  };

  // save note
  const handleSave = async () => {
    const t = (title || '').trim();
    const d = (desc || '').trim();
    if (!t) {
      Alert.alert('Falta título', 'Por favor escribe un título o usa Sugerir.');
      return;
    }
    if (editingId) {
      const list = notes.map(n => n.id === editingId ? { ...n, title: t, desc: d, tags: suggestion?.tags?.length ? suggestion.tags : (n.tags||[]), updatedAt: Date.now() } : n);
      setNotes(list);
      await persistNotes(list);
      Alert.alert('Nota actualizada');
    } else {
      const newItem = { id: Date.now().toString(), title: t, desc: d, tags: suggestion?.tags || [], createdAt: Date.now(), updatedAt: Date.now() };
      const list = [newItem, ...notes];
      setNotes(list);
      await persistNotes(list);
      Alert.alert('Nota guardada');
    }
    setOpenEditor(false);
    setEditingId(null);
    setTitle('');
    setDesc('');
    setSuggestion(null);
  };

  // delete note
  const handleDelete = async (id) => {
    Alert.alert('Eliminar', '¿Eliminar nota?', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Borrar', style: 'destructive', onPress: async () => {
        const list = notes.filter(n => n.id !== id);
        setNotes(list);
        await persistNotes(list);
        Alert.alert('Nota eliminada');
      } }
    ]);
  };

  // advanced suggest: analyze description + history + templates
  const handleSuggest = useCallback(async () => {
    // create suggestions using desc and notesHistory
    const s = await generateSuggestion(desc || title, notesHistory || notes);
    // also supplement by mixing in some base templates when desc short
    if ((desc||'').trim().length < 8) {
      // random extras
      const extra = BASE_SUGGESTIONS[Math.floor(Math.random() * BASE_SUGGESTIONS.length)];
      if (!s.title) s.title = extra;
    }
    setSuggestion(s);
    Alert.alert('Sugerencia generada', 'Revisa la sugerencia en el panel inferior. Toca "Aplicar sugerencia" para usarla.');
  }, [desc, title, notesHistory, notes]);

  // apply suggestion into editor fields (title + tags)
  const applySuggestion = () => {
    if (!suggestion) return;
    if (suggestion.title) setTitle(suggestion.title);
    // tags applied at save; keep suggestion.tags in memory
    Alert.alert('Sugerencia aplicada', 'El título y etiquetas sugeridas se usarán al guardar.');
  };

  // toggle theme
  const toggleTheme = async () => {
    setDark(d => { persistTheme(!d); return !d; });
  };

  /* -------------------- Render -------------------- */
  const theme = dark ? stylesDark : stylesLight;

  return (
    <SafeAreaView style={[baseStyles.container, theme.container]}>
      {/* Header */}
      <View style={baseStyles.headerRow}>
        <Text style={[baseStyles.headerTitle, theme.text]}>Notas</Text>
      </View>

      <View style={baseStyles.headerMain}>
        <Text style={[baseStyles.appTitle, theme.text]}>Bloc de Notas</Text>

        <View style={{ flexDirection: 'row' }}>
          <TouchableOpacity style={[baseStyles.chipBtn, { marginRight: 8 }]} onPress={() => setOpenProfile(true)}>
            <Text style={[baseStyles.chipText, { color: '#00D27F' }]}>Perfil</Text>
          </TouchableOpacity>
          <TouchableOpacity style={baseStyles.chipBtn} onPress={() => setOpenSettings(true)}>
            <Text style={[baseStyles.chipText, { color: '#00D27F' }]}>Ajustes</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* List */}
      {notes.length === 0 ? (
        <Text style={[baseStyles.emptyText, theme.muted]}>No hay notas. Toca el botón “＋” para crear una.</Text>
      ) : (
        <FlatList
          data={notes}
          keyExtractor={i => i.id}
          contentContainerStyle={{ paddingBottom: 140 }}
          renderItem={({ item }) => (
            <TouchableOpacity style={[baseStyles.card, theme.card]} onPress={() => handleEdit(item)} onLongPress={() => handleDelete(item.id)}>
              <Text style={[baseStyles.cardTitle, theme.text]} numberOfLines={1}>{item.title}</Text>
              {!!item.desc && <Text style={[baseStyles.cardDesc, theme.muted]} numberOfLines={2}>{item.desc}</Text>}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 }}>
                {(item.tags || []).map((tag, idx) => (
                  <View key={tag + idx} style={[baseStyles.tagPill, theme.tagPill, { marginRight: 6, marginBottom: 6 }]}>
                    <Text style={baseStyles.tagText}>#{tag}</Text>
                  </View>
                ))}
              </View>
            </TouchableOpacity>
          )}
        />
      )}

      {/* FAB + */}
      <TouchableOpacity style={[baseStyles.fab, { backgroundColor: '#00D27F' }]} onPress={handleNew}>
        <Text style={{ fontSize: 32, color: '#06202a', fontWeight: '800' }}>＋</Text>
      </TouchableOpacity>

      {/* Editor Modal */}
      <Modal visible={openEditor} animationType="slide">
        <KeyboardAvoidingView style={[baseStyles.editorContainer, theme.container]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {/* Top bar */}
          <View style={[baseStyles.editorTop, theme.card]}>
            <TouchableOpacity onPress={() => { setOpenEditor(false); setSuggestion(null); }}>
              <Text style={[baseStyles.topBtnText, theme.text]}>Cancelar</Text>
            </TouchableOpacity>
            <Text style={[baseStyles.editorTitle, theme.text]}>{editingId ? 'Editar nota' : 'Nueva nota'}</Text>
            <View style={{ flexDirection: 'row' }}>
              <TouchableOpacity onPress={handleSuggest} style={{ marginRight: 12 }}>
                <Text style={{ color: '#00D27F', fontWeight: '700' }}>Sugerir</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleSave}>
                <Text style={{ color: '#00D27F', fontWeight: '800' }}>Guardar</Text>
              </TouchableOpacity>
            </View>
          </View>

          <ScrollView contentContainerStyle={{ padding: 16 }}>
            <TextInput
              placeholder="Título"
              placeholderTextColor="#9aa0a6"
              value={title}
              onChangeText={setTitle}
              style={[baseStyles.inputTitle, theme.input]}
            />
            <TextInput
              placeholder="Escribe la descripción de tu nota"
              placeholderTextColor="#9aa0a6"
              value={desc}
              onChangeText={setDesc}
              style={[baseStyles.inputDesc, theme.input]}
              multiline
              textAlignVertical="top"
            />

            {/* Suggestion panel */}
            {suggestion && (
              <View style={[baseStyles.suggestBox, theme.card]}>
                <Text style={[baseStyles.suggestTitle, theme.text]}>Sugerencias de IA</Text>
                {!!suggestion.title && <Text style={[baseStyles.suggestText, theme.muted]}>Título recomendado: <Text style={{ fontWeight: '700' }}>{suggestion.title}</Text></Text>}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 }}>
                  {suggestion.tags.map((tag, idx) => (
                    <View key={tag + idx} style={[baseStyles.tagPill, theme.tagPill, { marginRight: 6, marginBottom: 6 }]}>
                      <Text style={baseStyles.tagText}>#{tag}</Text>
                    </View>
                  ))}
                </View>
                <TouchableOpacity onPress={applySuggestion} style={[baseStyles.applyBtn]}>
                  <Text style={baseStyles.applyBtnText}>Aplicar sugerencia</Text>
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* Profile modal */}
      <Modal visible={openProfile} transparent animationType="fade">
        <View style={modalStyles.modalOverlay}>
          <View style={[modalStyles.modalBox, theme.card]}>
            <Text style={[modalStyles.modalTitle, theme.text]}>Perfil</Text>
            <Text style={[modalStyles.label, theme.muted]}>Nombre</Text>
            <TextInput style={[modalStyles.input, theme.input]} value={profileName} onChangeText={setProfileName} />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 }}>
              <TouchableOpacity onPress={async () => { await persistName(profileName); setOpenProfile(false); Alert.alert('Perfil guardado'); }}>
                <Text style={{ color: '#00D27F' }}>Guardar</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setOpenProfile(false)}>
                <Text style={theme.text}>Cerrar</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Settings modal */}
      <Modal visible={openSettings} transparent animationType="fade">
        <View style={modalStyles.modalOverlay}>
          <View style={[modalStyles.modalBox, theme.card]}>
            <Text style={[modalStyles.modalTitle, theme.text]}>Ajustes</Text>
            <TouchableOpacity style={modalStyles.settingsRow} onPress={toggleTheme}>
              <Ionicons name="moon-outline" size={20} color="#00D27F" />
              <Text style={[modalStyles.settingsText, theme.text]}>Modo oscuro / claro</Text>
            </TouchableOpacity>

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 14 }}>
              <TouchableOpacity onPress={() => setOpenSettings(false)}>
                <Text style={theme.text}>Cerrar</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

    </SafeAreaView>
  );
}

/* -------------------- Styles -------------------- */
const baseStyles = StyleSheet.create({
  container: { flex: 1 },
  headerRow: { paddingHorizontal: 16, paddingTop: 12 },
  headerTitle: { fontSize: 16 },
  headerMain: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 6, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  appTitle: { fontSize: 22, fontWeight: '800' },
  chipBtn: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, borderColor: '#2b3945' },
  chipText: { fontWeight: '700' },

  emptyText: { color: '#8b98a6', textAlign: 'center', marginTop: 40 },

  card: { borderRadius: 12, padding: 14, marginHorizontal: 16, marginBottom: 12, borderWidth: 1, borderColor: '#1f2a44' },
  cardTitle: { fontSize: 17, fontWeight: '700' },
  cardDesc: { fontSize: 14, marginTop: 6 },
  tagPill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },

  fab: { position: 'absolute', right: 20, bottom: 30, width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', elevation: 6 },

  editorContainer: { flex: 1 },
  editorTop: { height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, borderBottomWidth: 1 },
  topBtnText: { fontSize: 15 },
  editorTitle: { fontSize: 16, fontWeight: '700' },

  inputTitle: { fontSize: 18, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, marginBottom: 12, borderWidth: 1 },
  inputDesc: { minHeight: 260, borderRadius: 12, padding: 12, borderWidth: 1 },

  suggestBox: { borderRadius: 12, padding: 12, marginTop: 12, borderWidth: 1 },
  suggestTitle: { fontWeight: '800', marginBottom: 8 },
  suggestText: { color: '#9aa0a6' },

  applyBtn: { marginTop: 10, backgroundColor: '#00D27F', paddingVertical: 12, borderRadius: 10, alignItems: 'center' },
  applyBtnText: { color: '#06202a', fontWeight: '800' },
});

const stylesLight = {
  container: { backgroundColor: '#ffffff' },
  text: { color: '#0b1220' },
  muted: { color: '#475569' },
  card: { backgroundColor: '#ffffff', borderColor: '#e5e7eb' },
  input: { backgroundColor: '#ffffff', borderColor: '#e5e7eb', color: '#0b1220' },
  tagPill: { backgroundColor: '#eef2ff', borderColor: '#e5e7eb' },
};

const stylesDark = {
  container: { backgroundColor: '#0b1220' },
  text: { color: '#ffffff' },
  muted: { color: '#9ca3af' },
  card: { backgroundColor: '#0f172a', borderColor: '#1f2a44' },
  input: { backgroundColor: '#0f172a', borderColor: '#1f2a44', color: '#fff' },
  tagPill: { backgroundColor: '#111827', borderColor: '#1f2a44' },
};

/* -------------------- Modal small styles -------------------- */
const modalStyles = StyleSheet.create({
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center' },
  modalBox: { width: '88%', padding: 16, borderRadius: 12 },
  modalTitle: { fontSize: 18, fontWeight: '800', marginBottom: 8 },
  input: { borderWidth: 1, borderRadius: 10, padding: 10 },
  label: { fontSize: 14, marginBottom: 6 },
  settingsRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  settingsText: { marginLeft: 8, fontSize: 15 },
});

/* -------------------- Extra helpers that require AsyncStorage (inline) -------------------- */
/* Note: prompt() isn't available — to change name we used profile input and Save button above.
   Persist functions declared earlier (persistName) are used inside modals. */

async function persistName(name) {
  try { await AsyncStorage.setItem(KS.NAME, name); } catch (e) { console.log('persistName', e); }
}
