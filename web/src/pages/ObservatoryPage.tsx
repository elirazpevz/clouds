import { ObservatoryView } from "../components/ObservatoryView";
import { useAppContext } from "../lib/appContext";

export function ObservatoryPage() {
  const { getToken, pushToast } = useAppContext();
  return <ObservatoryView getToken={getToken} onToast={pushToast} />;
}
