import { useEffect } from "react";
import { AdminView } from "../components/AdminView";

export function AdminPage() {
  useEffect(() => {
    document.title = "Aurelia Skies — Admin Console";
  }, []);

  return <AdminView />;
}
