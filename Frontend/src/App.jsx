import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from './context/AuthContext';
import { PreferencesProvider, usePreferences } from './context/PreferencesContext';
import Layout from './components/Layout';
import ProtectedRoute from './components/ProtectedRoute';

import Home from './pages/Home';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import UserList from './pages/UserList';
import UserForm from './pages/UserForm';
import Permissions from './pages/Permissions';
import Profile from './pages/Profile';
import ChangePassword from './pages/ChangePassword';
import PurchaseManagement from './pages/PurchaseManagement';
import SupplierManagement from './pages/SupplierManagement';
import ItemManagement from './pages/ItemManagement';
import QuotationManagement from './pages/QuotationManagement';
import CreateStockRequest from './pages/CreateStockRequest';
import MyDepartmentRequests from './pages/MyDepartmentRequests';
import RequestDetails from './pages/RequestDetails';
import AuditRequestHistory from './pages/AuditRequestHistory';
import FutureBudgetReport from './pages/FutureBudgetReport';
import FaceVerifyMobile from './pages/FaceVerifyMobile';
import SupplierTracking from './pages/SupplierTracking';
import BarcodeViewPage from './pages/BarcodeViewPage';

function App() {
  return (
    <BrowserRouter>
      <PreferencesProvider>
        <AuthProvider>
          <Toaster position="top-right" />
          <Routes>
            {/* Public Routes */}
            <Route path="/" element={<Home />} />
            <Route path="/login" element={<Login />} />
            <Route path="/verify-face-mobile/:sessionId" element={<FaceVerifyMobile />} />
            {/* Public barcode scan view – no login required */}
            <Route path="/b/:barcodeValue" element={<BarcodeViewPage />} />

          {/* Core Access - All roles can see dashboard, users list, profile, and change password */}
          <Route element={<ProtectedRoute allowedRoles={['Admin', 'Store Manager', 'Department Staff', 'Department Head']} />}>
            <Route path="/dashboard" element={<Layout><Dashboard /></Layout>} />
            <Route path="/users" element={<Layout><UserList /></Layout>} />
            <Route path="/profile" element={<Layout><Profile /></Layout>} />
            <Route path="/change-password" element={<Layout><ChangePassword /></Layout>} />
            <Route path="/stock-requests" element={<Layout><MyDepartmentRequests /></Layout>} />
            <Route path="/stock-requests/create" element={<Layout><CreateStockRequest /></Layout>} />
            <Route path="/stock-requests/:id" element={<Layout><RequestDetails /></Layout>} />
          </Route>

          {/* Purchase Management Access - Admin and Store Manager */}
          <Route element={<ProtectedRoute allowedRoles={['Admin', 'Store Manager']} />}>
            <Route path="/suppliers" element={<Layout><SupplierManagement /></Layout>} />
            <Route path="/items" element={<Layout><ItemManagement /></Layout>} />
            <Route path="/quotations" element={<Layout><QuotationManagement /></Layout>} />
            <Route path="/purchase-orders" element={<Layout><PurchaseManagement /></Layout>} />
            <Route path="/future-budget" element={<Layout><FutureBudgetReport /></Layout>} />
            <Route path="/supplier-tracking" element={<Layout><SupplierTracking /></Layout>} />
          </Route>

          {/* User Management - All roles (if Admin allows CRUD) can access create/edit pages */}
          <Route element={<ProtectedRoute allowedRoles={['Admin', 'Store Manager', 'Department Staff', 'Department Head']} />}>
            <Route path="/users/new" element={<Layout><UserForm /></Layout>} />
            <Route path="/users/edit/:id" element={<Layout><UserForm /></Layout>} />
          </Route>

          {/* Admin Only - Logs and Permissions Dashboard */}
          <Route element={<ProtectedRoute allowedRoles={['Admin']} />}>
            <Route path="/permissions" element={<Layout><Permissions /></Layout>} />
            <Route path="/audit-requests" element={<Layout><AuditRequestHistory /></Layout>} />
          </Route>

            {/* Fallback */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </AuthProvider>
      </PreferencesProvider>
    </BrowserRouter>
  );
}

const NotFound = () => {
  const { t } = usePreferences();

  return (
    <div style={{ padding: '2rem', textAlign: 'center' }}>
      <h1>{t('pageNotFoundTitle')}</h1>
      <p>{t('pageNotFoundBody')}</p>
    </div>
  );
};

export default App;
