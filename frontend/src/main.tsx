import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./app/App";
import { DeferredContent } from "./components/DeferredContent";
import "./styles.css";
import "./app/themes/event-themes.css";

const AdminPage = React.lazy(() => import("./features/admin/components/AdminPage"));
const isAdminPath = /^\/admin\/?$/.test(window.location.pathname);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <DeferredContent
      failure="Nie udało się otworzyć strony. Odśwież ją i spróbuj ponownie."
      fallback={
        <p className="page-container" role="status">
          {isAdminPath ? "Ładuję panel…" : "Wczytuję stronę…"}
        </p>
      }
    >
      {isAdminPath ? <AdminPage /> : <App />}
    </DeferredContent>
  </React.StrictMode>,
);
