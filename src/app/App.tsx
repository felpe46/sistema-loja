import { useState } from 'react';
import {
  BrowserRouter,
  Link,
  Navigate,
  NavLink,
  Outlet,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom';
import { SessionProvider } from '../features/auth/session';
import { useSession } from '../features/auth/useSession';
import { LoginPage } from '../features/auth/LoginPage';
import { OrdersPage } from '../features/orders/OrdersPage';
import { CompletedOrdersPage } from '../features/orders/CompletedOrdersPage';
import { OrderEditor } from '../features/orders/OrderEditor';
import { OrderDetailPage } from '../features/orders/OrderDetailPage';
import { ProductDetailPage, ProductFormPage, ProductsPage } from '../features/products/ProductPages';
import { TeamPage } from '../features/team/TeamPage';
import { ReportsPage } from '../features/reports/ReportsPage';
import { ErrorMessage, ResourceStatus } from '../shared/ui';
function Protected({ admin = false }: { admin?: boolean }) {
  const { state } = useSession();
  if (!state.session?.user) return <Navigate to="/login" replace />;
  if (admin && state.session.user.role !== 'admin') return <Navigate to="/pedidos" replace />;
  return <Outlet />;
}
function Layout() {
  const { state, logout } = useSession(),
    [error, setError] = useState(''),
    location = useLocation();
  const user = state.session?.user;
  const links = [
    ['/pedidos', 'Pedidos'],
    ...(user?.role === 'staff' ? [['/pedidos-finalizados', 'Pedidos Finalizados']] : []),
    ...(user?.role === 'admin'
      ? [
          ['/cardapio', 'Cardápio'],
          ['/equipe', 'Equipe'],
          ['/relatorios', 'Relatórios'],
        ]
      : []),
  ];
  const current = links.find(([path]) =>
    location.pathname === path || location.pathname.startsWith(path + '/'),
  )?.[1] || 'Página';
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="sb-brand">
          <Link className="brand" to="/pedidos">
            <img src="/marca.svg" width="40" height="40" alt="" />
            Comanda
          </Link>
        </div>
        <nav aria-label="Principal">
          {links.map(([path, label]) => (
            <NavLink
              key={path}
              to={path}
              className={({ isActive }) => 'nav-item ' + (isActive ? 'selected' : '')}
            >
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="sb-user">
          <span className="avatar">{user?.name.slice(0, 2).toUpperCase()}</span>
          <div>
            <strong>{user?.name}</strong>
            <small>{user?.role === 'admin' ? 'Administrador' : 'Funcionário'}</small>
          </div>
          <button
            className="icon-btn"
            aria-label="Sair da conta"
            onClick={() => void logout().catch((problem) => setError((problem as Error).message))}
          >
            ↪
          </button>
        </div>
      </aside>
      <section className="workspace">
        <header className="topbar">
          <div>
            Frente de loja <span className="slash">/</span>
            <strong>{current}</strong>
          </div>
          <span className="status">Servidor local</span>
        </header>
        <main className="content">
          <ErrorMessage message={error} />
          <Outlet />
        </main>
      </section>
    </div>
  );
}
function NotFound() {
  return (
    <main className="startup-error">
      <h1>Página não encontrada</h1>
      <p>Confira o endereço ou volte ao atendimento.</p>
      <Link className="btn primary" to="/pedidos">
        Ver pedidos
      </Link>
    </main>
  );
}
function AppRoutes() {
  const { state, reload } = useSession();
  if (state.loading || state.error)
    return (
      <main className="startup-error">
        <ResourceStatus loading={state.loading} error={state.error} retry={reload} />
      </main>
    );
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<Protected />}>
        <Route element={<Layout />}>
          <Route index element={<Navigate to="/pedidos" replace />} />
          <Route path="/pedidos" element={<OrdersPage />} />
          <Route path="/pedidos-finalizados" element={<CompletedOrdersPage />} />
          <Route path="/pedidos/novo" element={<OrderEditor />} />
          <Route path="/pedidos/:id" element={<OrderDetailPage />} />
          <Route path="/pedidos/:id/itens/novo" element={<OrderEditor />} />
          <Route element={<Protected admin />}>
            <Route path="/cardapio" element={<ProductsPage />} />
            <Route path="/cardapio/novo" element={<ProductFormPage />} />
            <Route path="/cardapio/:id" element={<ProductDetailPage />} />
            <Route path="/cardapio/:id/editar" element={<ProductFormPage />} />
            <Route path="/equipe" element={<TeamPage />} />
            <Route path="/relatorios" element={<ReportsPage />} />
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
export function App() {
  return (
    <BrowserRouter>
      <SessionProvider>
        <AppRoutes />
      </SessionProvider>
    </BrowserRouter>
  );
}
