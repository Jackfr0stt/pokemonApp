import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GameProvider } from '@/lib/GameContext';
import { getEmbeddedGame } from '@/lib/mgba/embedded';
import { clearGameData } from '@/lib/newRun';
import { colors } from '@/lib/theme';

// For the desktop app's New run (desktop/play/play.js)
if (getEmbeddedGame()) Object.assign(window, { clearGameData });

export default function RootLayout() {
  return (
    <GameProvider>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false }} />
    </GameProvider>
  );
}
