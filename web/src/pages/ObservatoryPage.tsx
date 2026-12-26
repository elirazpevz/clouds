import { useEffect } from "react";
import { ObservatoryView } from "../components/ObservatoryView";
import { useAppContext } from "../lib/appContext";

export function ObservatoryPage() {
  const { getToken, pushToast } = useAppContext();

  useEffect(() => {
    document.title = "Aurelia Skies — The Observatory";
  }, []);

  return <ObservatoryView getToken={getToken} onToast={pushToast} />;
}
