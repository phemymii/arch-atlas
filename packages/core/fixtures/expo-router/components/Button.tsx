import { Text, Platform } from 'react-native';

export function Button({ label }: { label: string }) {
  return <Text>{label}{Platform.OS}</Text>;
}
