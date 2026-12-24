import { Slot } from "expo-router"
import { SafeAreaProvider } from "react-native-safe-area-context"
import { ThemeProvider } from "../../../openboard/src/theme"
import { FlowProvider } from "../api/live.tsx"
import { readToken } from "../api/token.ts"
import { Shell } from "../ui/shell"
import { ThemeVars } from "../ui/theme-vars"
import "../ui/web.css"

// Take the token out of the address before the router reads it.
readToken()

export default function Layout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <ThemeVars />
        <FlowProvider>
          <Shell>
            <Slot />
          </Shell>
        </FlowProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  )
}
