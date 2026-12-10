/**
 * @fileoverview Root shell & lifecycle orchestrator untuk DREAMSHEEP Production PWA.
 * Mengelola transisi tahap aplikasi (`splash` -> `onboarding` -> `login` -> `app`),
 * pemulihan sesi Supabase, serta tata letak responsif `DesktopShell` dan `MobileShell`.
 * @see docs/SRS.md §4 & §8, docs/SDD.md §7
 */
import { useEffect, useState } from "react";
import { Bell, History, LayoutDashboard, Settings, UserRound } from "lucide-react";
import { ServiceProvider, useServices } from "./services/ServiceContext";
import { useTelemetry } from "./hooks/useTelemetry";

import MobileShell from "./components/layout/MobileShell";
import AppHeader from "./components/layout/AppHeader";
import MobileAccountMenu from "./components/layout/MobileAccountMenu";
import BottomNav from "./components/layout/BottomNav";
import DesktopShell from "./components/layout/DesktopShell";

import SplashScreen from "./pages/SplashScreen";
import OnboardingPage from "./pages/OnboardingPage";
import LoginPage from "./pages/LoginPage";
import DashboardPage from "./pages/DashboardPage";
import HistoryPage from "./pages/HistoryPage";
import NotificationsPage from "./pages/NotificationsPage";
import ProfilePage from "./pages/ProfilePage";
import AdminSettingsPage from "./pages/AdminSettingsPage";
import AboutDialog from "./components/layout/AboutDialog";

const ONBOARDING_KEY = "dreamsheep_onboarding_done_v1";

function AppFlow() {
  const { authService, monitoringService } = useServices();
  const { snapshot, isBrowserOnline, deviceStatus } = useTelemetry();

  const [user, setUser] = useState(() => authService.getCurrentUser());
  const [stage, setStage] = useState("splash"); // 'splash' | 'onboarding' | 'login' | 'app'
  const [activeTab, setActiveTab] = useState("dashboard"); // 'dashboard' | 'history' | 'profile'
  const [subPage, setSubPage] = useState(null); // null | 'notifications' | 'admin-settings'
  const [notifications, setNotifications] = useState([]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isAboutOpen, setIsAboutOpen] = useState(false);

  useEffect(() => {
    if (authService.restoreSession) authService.restoreSession().then(setUser).catch(() => setUser(null));
  }, [authService]);

  useEffect(() => {
    if (!user) return undefined;
    let active = true;
    const refreshNotifications = () => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      monitoringService
        .getNotifications()
        .then((items) => {
          if (active) setNotifications(items);
        })
        .catch(() => {});
    };

    refreshNotifications();
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      refreshNotifications();
    }, 30_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") refreshNotifications();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [user, subPage, monitoringService]);

  const handleSplashFinish = () => {
    if (user) {
      setStage("app");
      return;
    }
    const onboardingDone = localStorage.getItem(ONBOARDING_KEY) === "1";
    setStage(onboardingDone ? "login" : "onboarding");
  };

  const handleOnboardingComplete = () => {
    localStorage.setItem(ONBOARDING_KEY, "1");
    setStage("login");
  };

  const handleLoginSuccess = (loggedUser) => {
    setUser(loggedUser);
    setStage("app");
    setActiveTab("dashboard");
    setSubPage(null);
  };

  const handleLogout = async () => {
    await authService.logout();
    setUser(null);
    setSubPage(null);
    setStage("login");
  };

  const handleMarkNotificationRead = async (id) => {
    await monitoringService.markNotificationRead(id);
    setNotifications(await monitoringService.getNotifications());
  };

  const handleSwitchDemoRole = (nextRole) => {
    const updated = authService.switchDemoRole(nextRole);
    setUser(updated);
    if (nextRole !== "admin" && subPage === "admin-settings") {
      setSubPage(null);
    }
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const openHelp = () => window.open("https://wa.me/6287874708955", "_blank", "noopener,noreferrer");
  const openAbout = () => setIsAboutOpen(true);
  const pageTitles = { dashboard: "Dashboard", history: "Riwayat Data", notifications: "Notifikasi", "admin-settings": "Pengaturan Sistem", profile: "Profil Pengguna" };
  const lastUpdatedLabel = snapshot?.recordedAt
    ? new Date(snapshot.recordedAt).toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

  return (
    <MobileShell isBrowserOnline={isBrowserOnline} lastUpdatedLabel={lastUpdatedLabel}>
      <AboutDialog open={isAboutOpen} onClose={() => setIsAboutOpen(false)} />
      {stage === "splash" && <SplashScreen onFinish={handleSplashFinish} />}

      {stage === "onboarding" && <OnboardingPage onComplete={handleOnboardingComplete} />}

      {stage === "login" && <LoginPage onLoginSuccess={handleLoginSuccess} />}

      {stage === "app" && user && (
        <>
          <DesktopShell
            collapsed={sidebarCollapsed}
            user={user}
            unreadCount={unreadCount}
            onOpenProfile={() => { setSubPage(null); setActiveTab("profile"); }}
            onOpenNotifications={() => setSubPage("notifications")}
            onHelp={openHelp}
            onAbout={openAbout}
            onLogout={handleLogout}
            onToggle={() => setSidebarCollapsed((value) => !value)}
            deviceStatus={deviceStatus}
            sidebar={
              <nav className="space-y-5 px-3 py-5" aria-label="Navigasi utama">
                {[{ title: "Main", items: [{ id: "dashboard", label: "Dashboard", icon: LayoutDashboard }, { id: "history", label: "Riwayat Data", icon: History }, { id: "notifications", label: "Notifikasi", icon: Bell, badge: unreadCount }] }, ...(user.role === "admin" ? [{ title: "Admin", items: [{ id: "admin-settings", label: "Pengaturan", icon: Settings }] }] : [])].map((group) => (
                  <div key={group.title}>
                    {!sidebarCollapsed && <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.14em] text-[#9AA7B5]">{group.title}</p>}
                    <div className="space-y-1">{group.items.map((item) => { const Icon = item.icon; const active = activeTab === item.id || subPage === item.id; return <button key={item.id} type="button" title={sidebarCollapsed ? item.label : undefined} onClick={() => { setSubPage(item.id === "admin-settings" || item.id === "notifications" ? item.id : null); setActiveTab(item.id); }} className={`flex w-full items-center rounded-xl px-3 py-2.5 text-left text-xs font-semibold ${sidebarCollapsed ? "justify-center" : "gap-3"} ${active ? "bg-[#EEF4FC] text-[#23436B]" : "text-[#5E6D7E] hover:bg-[#F2F5F7]"}`}><Icon size={17} aria-hidden="true" />{!sidebarCollapsed && <><span>{item.label}</span>{item.badge > 0 && <span className="ml-auto rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] text-rose-700">{item.badge}</span>}</>}</button>; })}</div>
                  </div>
                ))}
              </nav>
            }
            header={<div className="min-w-0"><h1 className="truncate text-base font-extrabold text-[#101D2E]">{pageTitles[subPage || activeTab] || "Dashboard"}</h1><p className="truncate text-[11px] text-[#5E6D7E]">DreamSheep Monitoring System • {user.farmName}</p></div>}
          >
            {subPage === "notifications" ? <NotificationsPage notifications={notifications} onMarkRead={handleMarkNotificationRead} onBack={() => setSubPage(null)} /> : subPage === "admin-settings" && user.role === "admin" ? <AdminSettingsPage currentUser={user} onBack={() => setSubPage(null)} /> : activeTab === "dashboard" ? <DashboardPage snapshot={snapshot} /> : activeTab === "history" ? <HistoryPage /> : <ProfilePage user={user} onUserUpdated={setUser} onSwitchDemoRole={handleSwitchDemoRole} onLogout={handleLogout} />}
          </DesktopShell>
          <div className="lg:hidden">
          {!subPage && (
            <AppHeader
              farmName={user.farmName}
              userName={user.fullName.split(" ")[0]}
              deviceStatus={deviceStatus}
              unreadCount={unreadCount}
              onOpenNotifications={() => setSubPage("notifications")}
              onOpenProfile={() => { setSubPage(null); setActiveTab("profile"); }}
              user={user}
              onHelp={openHelp}
              onAbout={openAbout}
              onLogout={handleLogout}
            />
          )}

          {subPage === "notifications" ? (
            <NotificationsPage
              notifications={notifications}
              onMarkRead={handleMarkNotificationRead}
              onBack={() => setSubPage(null)}
            />
          ) : subPage === "admin-settings" && user.role === "admin" ? (
            <AdminSettingsPage currentUser={user} onBack={() => setSubPage(null)} />
          ) : activeTab === "dashboard" ? (
            <DashboardPage
              snapshot={snapshot}
            />
          ) : activeTab === "history" ? (
            <HistoryPage />
          ) : (
            <ProfilePage
              user={user}
              onUserUpdated={setUser}
              onSwitchDemoRole={handleSwitchDemoRole}
              onLogout={handleLogout}
            />
          )}

          <BottomNav
            isAdmin={user.role === "admin"}
            activeTab={activeTab}
            onChangeTab={(nextTab) => {
              setSubPage(nextTab === "admin-settings" ? "admin-settings" : null);
              setActiveTab(nextTab);
            }}
          />
          </div>
        </>
      )}
    </MobileShell>
  );
}

export default function App() {
  return (
    <ServiceProvider>
      <AppFlow />
    </ServiceProvider>
  );
}
