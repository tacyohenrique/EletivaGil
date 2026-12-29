import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { lazy, Suspense, useEffect } from "react";
import { Route, Switch, Redirect, useLocation } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";

// O painel e a biblioteca de planilhas só são baixados por quem administra
const Admin = lazy(() => import("./pages/Admin"));

const titulos: Record<string, string> = {
  "/": "Entrada",
  "/login": "Entrada",
  "/dashboard": "Página do aluno",
  "/admin": "Painel administrativo",
};

function Router() {
  const [rota] = useLocation();
  useEffect(() => {
    document.title = `${titulos[rota] ?? "Página não encontrada"} | Eletiva Gil`;
  }, [rota]);
  return (
    <Switch>
      <Route path="/" component={() => <Redirect to="/login" />} />
      <Route path="/login" component={Login} />
      <Route path="/dashboard" component={Dashboard} />
      <Route path="/admin" component={Admin} />
      <Route path="/404" component={NotFound} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="light">
        <TooltipProvider>
          <Toaster richColors position="top-right" />
          <Suspense fallback={<p role="status" className="p-8 text-center text-muted-foreground">Carregando...</p>}>
            <Router />
          </Suspense>
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
