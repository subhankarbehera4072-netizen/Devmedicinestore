import React, { useEffect, useState } from 'react';
import { AppProvider } from './context/AppContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { CustomerStorefront } from './components/CustomerStorefront';
import { AdminPanel } from './components/admin/AdminPanel';
import { DeliveryPortal } from './components/DeliveryPortal';

type PortalMode = 'storefront' | 'admin' | 'delivery';

function AppShell() {
  const [adminInitialSection, setAdminInitialSection] = useState<'dashboard' | 'store_media'>('dashboard');
  const [portal, setPortal] = useState<PortalMode>(() => {
    const hash = window.location.hash.replace('#', '');
    if (hash === 'admin' || hash.startsWith('admin:')) return 'admin';
    if (hash === 'delivery') return 'delivery';
    return 'storefront';
  });

  const switchPortal = (next: PortalMode, section: 'dashboard' | 'store_media' = 'dashboard') => {
    if (next === 'admin') {
      setAdminInitialSection(section);
    }
    setPortal(next);
    window.location.hash = next === 'storefront' ? '' : next;
    window.scrollTo({ top: 0 });
  };

  if (portal === 'admin') {
    return (
      <AdminPanel
        initialSection={adminInitialSection}
        onBackToStore={() => switchPortal('storefront')}
      />
    );
  }

  if (portal === 'delivery') {
    return <DeliveryPortal onBackToStore={() => switchPortal('storefront')} />;
  }

  return (
    <CustomerStorefront
      onSwitchToAdmin={(section) => switchPortal('admin', section || 'dashboard')}
      onSwitchToDelivery={() => switchPortal('delivery')}
    />
  );
}

export default function App() {
  const [mapsQuotaReached, setMapsQuotaReached] = useState(false);

  useEffect(() => {
    const onQuota = () => setMapsQuotaReached(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  return (
    <ErrorBoundary>
      {mapsQuotaReached ? (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      ) : null}
      <AppProvider>
        <AppShell />
      </AppProvider>
    </ErrorBoundary>
  );
}
