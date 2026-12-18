import "@fontsource/noto-sans-gujarati/400.css";
import "@fontsource/noto-sans-gujarati/600.css";
import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { useTranslation } from "react-i18next";
import { createBrowserRouter, Outlet, RouterProvider, useNavigate } from "react-router";
import "./auth";
import { config } from "./config";
import { Header } from "./components/Header";
import "./i18n";
import { flushQueue } from "./lib/offlineQueue";
import { enablePush, pushPermission } from "./lib/push";
import { handleNotificationTaps, isNative, routeExternalLinks } from "./native";
import { Admin } from "./pages/Admin";
import { AuthCallback } from "./pages/AuthCallback";
import { ClearHazard } from "./pages/ClearHazard";
import { Clinic } from "./pages/Clinic";
import { Found } from "./pages/Found";
import { Home } from "./pages/Home";
import { Profile } from "./pages/Profile";
import { ReportHazard } from "./pages/ReportHazard";
import { ReportStatus } from "./pages/ReportStatus";
import { Rescue } from "./pages/Rescue";
import { RoutePage } from "./pages/RoutePage";
import { Volunteer } from "./pages/Volunteer";
import "./styles.css";

function Layout() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  // Reports saved while offline are sent as soon as the network is back.
  useEffect(() => {
    const flush = () =>
      void flushQueue().then((sent) => {
        if (sent[0]) void navigate(`/report/${sent[0].caseId}`);
      });
    flush();
    window.addEventListener("online", flush);
    return () => window.removeEventListener("online", flush);
  }, [navigate]);

  // Android app: open rescue links from notifications, and refresh this install's push token.
  useEffect(() => {
    if (!isNative) return;
    let stop = () => {};
    void handleNotificationTaps((p) => void navigate(p)).then((s) => (stop = s));
    if (pushPermission() === "granted") void enablePush();
    return () => stop();
  }, [navigate]);

  return (
    <>
      {config.demoMode && <div className="demo-banner">{t("demo.banner")}</div>}
      <Header />
      <Outlet />
    </>
  );
}

routeExternalLinks();

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: "/", element: <Home /> },
      { path: "/found", element: <Found /> },
      { path: "/report/:id", element: <ReportStatus /> },
      { path: "/volunteer", element: <Volunteer /> },
      { path: "/cases/:id", element: <Rescue /> },
      { path: "/clinic", element: <Clinic /> },
      { path: "/admin", element: <Admin /> },
      { path: "/profile", element: <Profile /> },
      { path: "/hazard/new", element: <ReportHazard /> },
      { path: "/hazard/:id/clear", element: <ClearHazard /> },
      { path: "/route", element: <RoutePage /> },
      { path: "/auth/callback", element: <AuthCallback /> },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
