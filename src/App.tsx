import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import AuthProvider from './auth/AuthProvider';
import Login from './auth/Login';
import Landing from './landing/Landing';
import RequireAuth from './auth/RequireAuth';
import Onboarding from './onboarding/Onboarding';
import AppShell from './layout/AppShell';
import CatalogPage from './catalog/CatalogPage';
import ProductDetail from './catalog/ProductDetail';
import SupplierPanel from './supplier/SupplierPanel';
import CarrierBoard from './carrier/CarrierBoard';
import OrdersPage from './orders/OrdersPage';
import OrderDetail from './orders/OrderDetail';
import ToastProvider from './ui/Toast';

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route element={<RequireAuth />}>
            <Route path="/onboarding" element={<Onboarding />} />
            <Route element={<AppShell />}>
              <Route path="/catalogo" element={<CatalogPage />} />
              <Route path="/producto/:id" element={<ProductDetail />} />
              <Route path="/pedidos" element={<OrdersPage />} />
              <Route path="/pedidos/:id" element={<OrderDetail />} />
              <Route path="/proveedor" element={<SupplierPanel />} />
              <Route path="/transportista" element={<CarrierBoard />} />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/catalogo" replace />} />
        </Routes>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
