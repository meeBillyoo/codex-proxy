import { I18nProvider } from "./i18n/context";
import { ThemeProvider } from "./theme/context";
import { Dashboard } from "./app/Dashboard";
import { LoginGate } from "./app/LoginGate";

export { TabBar } from "./app/TabBar";
export { shouldAutoOpenUpdateModal } from "./update-modal-policy";

export function App() {
  return (
    <I18nProvider>
      <ThemeProvider>
        <LoginGate>
          <Dashboard />
        </LoginGate>
      </ThemeProvider>
    </I18nProvider>
  );
}
