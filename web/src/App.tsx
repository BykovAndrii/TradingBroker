// Routes of the app. Pages under <RequireAuth> need a logged-in user.

import type { ReactNode } from "react";
import { Route, Routes } from "react-router";
import { RequireAuth } from "./auth/RequireAuth";
import { Layout } from "./components/Layout";
import { HistoryPage } from "./pages/HistoryPage";
import { HomePage } from "./pages/HomePage";
import { InstrumentPage } from "./pages/InstrumentPage";
import { LearnPage } from "./pages/LearnPage";
import { LoginPage } from "./pages/LoginPage";
import { MarketPage } from "./pages/MarketPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { OrdersPage } from "./pages/OrdersPage";
import { PortfolioPage } from "./pages/PortfolioPage";
import { ProfilePage } from "./pages/ProfilePage";
import { RegisterPage } from "./pages/RegisterPage";
import { RulesPage } from "./pages/RulesPage";
import { WelcomePage } from "./pages/WelcomePage";

const privatePage = (page: ReactNode) => <RequireAuth>{page}</RequireAuth>;

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="login" element={<LoginPage />} />
        <Route path="register" element={<RegisterPage />} />
        <Route path="rules" element={<RulesPage />} />
        <Route path="learn" element={<LearnPage />} />

        <Route path="welcome" element={privatePage(<WelcomePage />)} />
        <Route path="market" element={privatePage(<MarketPage />)} />
        <Route path="market/:ticker" element={privatePage(<InstrumentPage />)} />
        <Route path="portfolio" element={privatePage(<PortfolioPage />)} />
        <Route path="orders" element={privatePage(<OrdersPage />)} />
        <Route path="history" element={privatePage(<HistoryPage />)} />
        <Route path="profile" element={privatePage(<ProfilePage />)} />

        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
