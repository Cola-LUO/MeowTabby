import { AnchoredToastProvider, ToastProvider } from "@/components/ui/base-ui/toast"
import FloatingButton from "./components/floating-button"

// `portalContainer` is the themed wrapper, for the same reason as ../selection.content/app.tsx.
export default function App({ portalContainer }: { portalContainer: HTMLElement }) {
  return (
    <ToastProvider portalProps={{ container: portalContainer }}>
      <AnchoredToastProvider portalProps={{ container: portalContainer }}>
        <FloatingButton />
      </AnchoredToastProvider>
    </ToastProvider>
  )
}
