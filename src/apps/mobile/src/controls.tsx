import { Pressable, StyleSheet, Text } from 'react-native';

export function Button({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.button, (pressed || disabled) && styles.dim]}>
    <Text style={styles.buttonText}>{label}</Text>
  </Pressable>;
}

export const styles = StyleSheet.create({
  page: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 24, paddingVertical: 54, backgroundColor: '#edf2ef' },
  card: { width: '100%', maxWidth: 480, backgroundColor: 'white', borderRadius: 18, padding: 24, gap: 14 },
  bar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  brand: { fontSize: 20, fontWeight: '700', color: '#174839' },
  link: { color: '#174839', fontSize: 16, padding: 8 },
  heading: { fontSize: 30, fontWeight: '600', color: '#172f27' },
  button: { backgroundColor: '#18523f', borderRadius: 9, padding: 14 },
  buttonText: { color: 'white', fontSize: 17, textAlign: 'center' },
  dim: { opacity: 0.65 },
  input: { borderWidth: 1, borderColor: '#788c82', borderRadius: 8, padding: 12, fontSize: 18 },
});
