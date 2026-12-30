import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { syncUrl, type SyncStatus } from '@/lib/mgba/useMgbaSync';
import { colors, font, radius, spacing } from '@/lib/theme';

const GREEN = colors.types.grass;
const RED   = colors.types.fire;

export function syncColor(status: SyncStatus): string {
  if (status === 'synced') return GREEN;
  if (status === 'unreachable' || status === 'wrong-game') return RED;
  return status === 'off' ? colors.textMuted : colors.accent;
}

function statusText(status: SyncStatus, count: number, embedded: boolean): string {
  switch (status) {
    case 'synced':      return `Connected: ${count} Pokémon in your party and PC`;
    case 'connecting':  return 'Connecting…';
    case 'no-save':     return 'Connected. Load your save in the game.';
    case 'no-game':     return 'No game is running yet.';
    case 'wrong-game':  return `This game is not Radical Red 4.1${embedded ? ' or Emerald Imperium 1.3.1' : ''}.`;
    case 'unreachable': return "Can't reach mGBA. Check the address, that the script is loaded and the game isn't paused, and that both devices are on the same Wi-Fi.";
    default:            return 'Not connected';
  }
}

export default function MgbaSyncModal({
  visible, host, enabled, embedded, status, count, onConnect, onDisconnect, onClose,
}: {
  visible:      boolean;
  host:         string;
  enabled:      boolean;
  embedded:     boolean;   // the game runs beside the calculator, so there is nothing to set up
  status:       SyncStatus;
  count:        number;
  onConnect:    (host: string) => void;
  onDisconnect: () => void;
  onClose:      () => void;
}) {
  const [draft, setDraft] = useState(host);
  useEffect(() => { if (visible) setDraft(host); }, [visible, host]);

  const valid = syncUrl(draft) !== null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={st.wrap}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={st.card}>
          <Text style={st.title}>{embedded ? 'Sync with the game' : 'Sync with mGBA'}</Text>
          <Text style={st.body}>
            {embedded
              ? 'Your party and PC boxes are read from the game beside this window. Nothing to set up.'
              : "In mGBA, open Tools › Scripting and load radical-red-sync.lua. Then enter your PC's IP address."}
          </Text>
          {!embedded && <TextInput
            style={st.input}
            value={draft}
            onChangeText={setDraft}
            placeholder="192.168.1.20"
            placeholderTextColor={colors.textDim}
            autoCapitalize="none"
            autoCorrect={false}
            editable={!enabled}
            onSubmitEditing={() => valid && onConnect(draft)}
          />}
          <View style={st.statusRow}>
            <View style={[st.dot, { backgroundColor: syncColor(status) }]} />
            <Text style={st.status}>{statusText(status, count, embedded)}</Text>
          </View>
          <View style={st.buttons}>
            <TouchableOpacity onPress={onClose} style={st.button} activeOpacity={0.7}>
              <Text style={st.buttonText}>Close</Text>
            </TouchableOpacity>
            {embedded ? null : enabled ? (
              <TouchableOpacity onPress={onDisconnect} style={st.button} activeOpacity={0.7}>
                <Text style={[st.buttonText, { color: RED }]}>Disconnect</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                onPress={() => onConnect(draft)}
                disabled={!valid}
                style={[st.button, st.primary, !valid && { opacity: 0.4 }]}
                activeOpacity={0.7}
              >
                <Text style={[st.buttonText, { color: colors.primary }]}>Connect</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const st = StyleSheet.create({
  wrap:       { flex: 1, justifyContent: 'center', alignItems: 'center', padding: spacing.lg, backgroundColor: '#000000aa' },
  card:       {
    width: '100%', maxWidth: 420, gap: spacing.md, padding: spacing.lg,
    backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
  },
  title:      { color: colors.text, fontSize: 16, fontWeight: font.bold },
  body:       { color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  input:      {
    color: colors.text, fontSize: 15, padding: spacing.md,
    backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border,
  },
  statusRow:  { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dot:        { width: 8, height: 8, borderRadius: radius.full },
  status:     { flex: 1, color: colors.textMuted, fontSize: 12, lineHeight: 17 },
  buttons:    { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  button:     { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.full, borderWidth: 1, borderColor: colors.border },
  primary:    { backgroundColor: colors.primary + '18', borderColor: colors.primary + '44' },
  buttonText: { color: colors.textMuted, fontSize: 13, fontWeight: font.medium },
});
