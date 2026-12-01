import React, { useState, useEffect, Suspense, lazy } from 'react';
import Navbar from './components/Navbar';
import CitizenSearch from './components/CitizenSearch';
import Footer from './components/Footer';
import ScrollNavigator from './components/ScrollNavigator';
import CustomElectricCursor from './components/CustomElectricCursor';
import AntigravityBackground from './components/AntigravityBackground';
import ErrorBoundary from './components/ErrorBoundary';
import { subscribeToCloudRecords, subscribeToExternalTracking } from './utils/cloudSync';
import { getStoredRecords } from './utils/storage';
import { getStoredExternalTracking } from './utils/externalTrackingUtils';

const PrintReceiptModal = lazy(() => import('./components/PrintReceiptModal'));

export default function App() {
  const [records, setRecords] = useState(() => getStoredRecords());
  const [externalRecords, setExternalRecords] = useState(() => getStoredExternalTracking().records);
  const [printModalRecord, setPrintModalRecord] = useState(null);

  const [isDarkMode, setIsDarkMode] = useState(() => {
    const saved = localStorage.getItem('electricity_portal_theme');
    return saved !== 'light'; // default dark
  });

  useEffect(() => {
    // Live read-only cloud subscription to Firebase Firestore (allow empty array cleanly)
    const unsubscribe = subscribeToCloudRecords((cloudRecords) => {
      if (Array.isArray(cloudRecords)) {
        setRecords(cloudRecords);
      }
    });

    // Live read-only subscription to isolated External Tracking (Daily Excel)
    const unsubExternal = subscribeToExternalTracking((payload) => {
      if (payload && Array.isArray(payload.records)) {
        setExternalRecords(payload.records);
      }
    });

    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
      if (typeof unsubExternal === 'function') unsubExternal();
    };
  }, []);

  // Sync theme with DOM
  useEffect(() => {
    const root = document.documentElement;
    if (isDarkMode) {
      root.classList.add('dark');
      document.body.classList.add('dark-mode');
      localStorage.setItem('electricity_portal_theme', 'dark');
    } else {
      root.classList.remove('dark');
      document.body.classList.remove('dark-mode');
      localStorage.setItem('electricity_portal_theme', 'light');
    }
  }, [isDarkMode]);

  const [language, setLanguage] = useState(() => {
    return localStorage.getItem('electricity_portal_lang') || 'ku';
  });

  const toggleTheme = () => {
    setIsDarkMode(prev => !prev);
  };

  const handleLanguageChange = (newLang) => {
    setLanguage(newLang);
    localStorage.setItem('electricity_portal_lang', newLang);
  };

  return (
    <div className="relative min-h-screen flex flex-col font-kurdish antialiased bg-slate-50 dark:bg-[#080d1a] text-slate-900 dark:text-slate-100 transition-colors duration-300 overflow-x-hidden" dir="rtl">
      {/* Ambient Energy Aura Orbs (Pure radial-gradient: identical glow at 0% GPU blur cost) */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none z-0">
        <div
          className="absolute -top-40 -right-40 w-96 sm:w-[560px] h-96 sm:h-[560px] rounded-full"
          style={{ background: 'radial-gradient(circle, rgba(245, 158, 11, 0.14) 0%, rgba(234, 179, 8, 0.06) 45%, transparent 72%)' }}
        />
        <div
          className="absolute top-1/2 -left-40 w-96 sm:w-[580px] h-96 sm:h-[580px] rounded-full"
          style={{ background: 'radial-gradient(circle, rgba(6, 182, 212, 0.1) 0%, rgba(14, 165, 233, 0.04) 45%, transparent 72%)' }}
        />
        <div
          className="absolute -bottom-40 right-1/4 w-96 sm:w-[500px] h-96 sm:h-[500px] rounded-full"
          style={{ background: 'radial-gradient(circle, rgba(245, 158, 11, 0.09) 0%, rgba(249, 115, 22, 0.04) 45%, transparent 72%)' }}
        />
      </div>

      {/* 3D Antigravity Floating Particle Field */}
      <AntigravityBackground isDarkMode={isDarkMode} />

      {/* Navigation - Clean Citizen View */}
      <div className="relative z-10">
        <Navbar
          isDarkMode={isDarkMode}
          onToggleTheme={toggleTheme}
          language={language}
          onLanguageChange={handleLanguageChange}
        />
      </div>

      {/* Main Content Area */}
      <main className="relative z-10 flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6">
        <ErrorBoundary>
          <CitizenSearch
            records={records}
            externalRecords={externalRecords}
            language={language}
            onOpenPrintModal={(record) => {
              setPrintModalRecord(record);
            }}
          />
        </ErrorBoundary>
      </main>

      {/* Lazy-mounted Printable Receipt Modal */}
      {Boolean(printModalRecord) && (
        <Suspense fallback={null}>
          <PrintReceiptModal
            isOpen={Boolean(printModalRecord)}
            onClose={() => setPrintModalRecord(null)}
            record={printModalRecord}
            language={language}
          />
        </Suspense>
      )}

      {/* Floating Scroll Navigator (Top / Bottom) */}
      <ScrollNavigator />

      {/* Luxury Custom Electric Cursor & Click Shockwave */}
      <CustomElectricCursor />

      {/* Footer */}
      <div className="relative z-10">
        <Footer language={language} />
      </div>
    </div>
  );
}
