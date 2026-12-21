import { useRef, useState } from 'react';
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
import { ResetPasswordPage } from '../features/auth/ResetPasswordPage';
import { LoginPage } from '../features/auth/LoginPage';
import { useOrderUpdates } from '../features/orders/useOrderUpdates';
import { OrdersPage } from '../features/orders/OrdersPage';
import { CompletedOrdersPage } from '../features/orders/CompletedOrdersPage';
import { OrderEditor } from '../features/orders/OrderEditor';
import { OrderDetailPage } from '../features/orders/OrderDetailPage';
import { ProductDetailPage, ProductFormPage, ProductsPage } from '../features/products/ProductPages';
import { TeamPage } from '../features/team/TeamPage';
import { ReportsPage } from '../features/reports/ReportsPage';
import { SecurityPage } from '../features/security/SecurityPage';
import { SecurityAuditPage } from '../features/security/SecurityAuditPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { ErrorMessage, ResourceStatus } from '../shared/ui';
function Protected({ admin = false }: { admin?: boolean }) {
  const { state } = useSession();
  const location = useLocation();
  if (!state.session?.user) return <Navigate to="/login" replace />;
  if ((state.session.user.must_change_password || state.session.user.needs_mfa_setup) && location.pathname !== '/seguranca') return <Navigate to="/seguranca" replace />;
  if (admin && state.session.user.role !== 'admin') return <Navigate to="/pedidos" replace />;
  return <Outlet />;
}
function OrderConnection() {
  const { channel } = useOrderUpdates();
  const label = {
    live: 'Em tempo real', connecting: 'Conectando…', hidden: 'Em pausa', fallback: 'A cada 5 s',
  };
  return <span className={'status order-connection ' + channel} aria-live="polite">{label[channel]}</span>;
}
function Layout() {
  const { state, logout } = useSession(),
    [error, setError] = useState(''),
    location = useLocation();
  const [menuOpen, setMenuOpen] = useState(() => !window.matchMedia?.('(max-width: 730px)').matches);
  const menuToggle = useRef<HTMLButtonElement>(null);
  function setMenuVisibility(open: boolean) {
    setMenuOpen(open);
    menuToggle.current?.focus();
  }
  function closeMobileMenu() {
    if (window.matchMedia?.('(max-width: 730px)').matches) setMenuVisibility(false);
  }
  const user = state.session?.user;
  const restricted = user?.must_change_password || user?.needs_mfa_setup;
  const links = restricted ? [['/seguranca', 'Segurança da conta']] : [
    ['/seguranca', 'Segurança da conta'],
    ['/pedidos', 'Pedidos'],
    ...(user?.role === 'staff' ? [['/pedidos-finalizados', 'Pedidos Finalizados']] : []),
    ...(user?.role === 'admin'
      ? [
          ['/cardapio', 'Cardápio'],
          ['/equipe', 'Equipe'],
          ['/relatorios', 'Relatórios'],
          ['/configuracoes', 'Configurações'],
          ['/seguranca/historico', 'Histórico de segurança'],
        ]
      : []),
  ];
  const current = [...links].sort((a, b) => b[0].length - a[0].length).find(([path]) =>
    location.pathname === path || location.pathname.startsWith(path + '/'),
  )?.[1] || 'Página';
  return (
    <div className={menuOpen ? 'shell' : 'shell menu-collapsed'}>
      <aside id="main-sidebar" className="sidebar" hidden={!menuOpen} onKeyDown={(event) => {
        if (event.key === 'Escape') {
          setMenuVisibility(false);
        }
      }}>
        <div className="sb-brand">
          <Link className="brand" to="/pedidos" onClick={closeMobileMenu}>
            <img src="/marca.svg" width="40" height="40" alt="" />
            Comanda
          </Link>
        </div>
        <nav aria-label="Principal">
          {links.map(([path, label]) => (
            <NavLink
              key={path}
              onClick={closeMobileMenu}
              to={path}
              end={path === '/seguranca'}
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
          <div className="topbar-heading">
            <button
              ref={menuToggle}
              type="button"
              className="icon-btn menu-toggle"
              aria-label={menuOpen ? 'Recolher menu' : 'Abrir menu'}
              title={menuOpen ? 'Recolher menu' : 'Abrir menu'}
              aria-expanded={menuOpen}
              aria-controls="main-sidebar"
              onClick={() => setMenuVisibility(!menuOpen)}
            >
              <span className="menu-toggle-icon" aria-hidden="true"><span /><span /><span /></span>
            </button>
            <span className="topbar-title">
              <span className="topbar-prefix">Frente de loja <span className="slash">/</span></span>
              <strong>{current}</strong>
            </span>
          </div>
          {location.pathname === '/pedidos-finalizados' || location.pathname.split('/')[1] === 'pedidos'
            ? <OrderConnection /> : <span className="status">Servidor local</span>}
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
      <Route path="/redefinir-senha" element={<ResetPasswordPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route element={<Protected />}>
        <Route element={<Layout />}>
          <Route index element={<Navigate to="/pedidos" replace />} />
          <Route path="/seguranca" element={<SecurityPage />} />
          <Route path="/pedidos" element={<OrdersPage />} />
          <Route path="/delivery" element={<Navigate to="/pedidos" replace />} />
          <Route path="/pedidos-finalizados" element={<CompletedOrdersPage />} />
          <Route path="/pedidos/novo" element={<OrderEditor />} />
          <Route path="/pedidos/:id" element={<OrderDetailPage />} />
          <Route path="/pedidos/:id/itens/novo" element={<OrderEditor />} />
          <Route element={<Protected admin />}>
            <Route path="/seguranca/historico" element={<SecurityAuditPage />} />
            <Route path="/cardapio" element={<ProductsPage />} />
            <Route path="/cardapio/novo" element={<ProductFormPage />} />
            <Route path="/cardapio/:id" element={<ProductDetailPage />} />
            <Route path="/cardapio/:id/editar" element={<ProductFormPage />} />
            <Route path="/equipe" element={<TeamPage />} />
            <Route path="/relatorios" element={<ReportsPage />} />
            <Route path="/configuracoes" element={<SettingsPage />} />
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
