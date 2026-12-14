'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Download, Minus, X } from 'lucide-react';
import { notify } from '@/lib/toast';

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};

type NavigatorWithStandalone = Navigator & { standalone?: boolean };

function isAppleMobileDevice() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function PwaStatus() {
  const pathname = usePathname();
  const [offline, setOffline] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [isAppleMobile, setIsAppleMobile] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [installMinimized, setInstallMinimized] = useState(false);

  useEffect(() => {
    if (pathname.startsWith('/my-')) setInstallMinimized(true);
  }, [pathname]);

  useEffect(() => {
    const network = () => setOffline(!navigator.onLine);
    const displayMode = window.matchMedia('(display-mode: standalone)');
    const checkInstalled = () => {
      setInstalled(displayMode.matches || (navigator as NavigatorWithStandalone).standalone === true);
    };
    const onInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
      setHelpOpen(false);
    };

    network();
    checkInstalled();
    setIsAppleMobile(isAppleMobileDevice());
    window.addEventListener('online', network);
    window.addEventListener('offline', network);
    window.addEventListener('beforeinstallprompt', onInstallPrompt);
    window.addEventListener('appinstalled', onInstalled);
    displayMode.addEventListener('change', checkInstalled);

    let timer: number | undefined;
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js')
        .then(registration => {
          if (registration.waiting) setUpdateReady(true);
          registration.addEventListener('updatefound', () => {
            const worker = registration.installing;
            if (!worker) return;
            worker.addEventListener('statechange', () => {
              if (worker.state === 'installed' && navigator.serviceWorker.controller) setUpdateReady(true);
            });
          });
          timer = window.setInterval(() => {
            registration.update().catch(() => undefined);
          }, 60 * 60 * 1000);
        })
        .catch(() => undefined);
    }

    return () => {
      window.removeEventListener('online', network);
      window.removeEventListener('offline', network);
      window.removeEventListener('beforeinstallprompt', onInstallPrompt);
      window.removeEventListener('appinstalled', onInstalled);
      displayMode.removeEventListener('change', checkInstalled);
      if (timer) window.clearInterval(timer);
    };
  }, []);

  async function installApp() {
    if (!installPrompt) return;
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === 'accepted') setInstalled(true);
      else setHelpOpen(true);
      setInstallPrompt(null);
    } catch {
      notify('The install prompt could not be opened. Use your browser menu to install Register.', 'error');
      setHelpOpen(true);
    }
  }

  return (
    <>
      {offline && (
        <div role="status" className="pwa-offline-notice">
          Offline. Changes need a server connection to save.
        </div>
      )}
      {updateReady && (
        <button type="button" className="pwa-update-button" onClick={() => window.location.reload()}>
          App update ready - reload
        </button>
      )}
      {!installed && (
        installMinimized ? (
          <button type="button" className="pwa-install-reopen" onClick={() => setInstallMinimized(false)} aria-label="Show install message">
            <Download size={19} aria-hidden="true" />
          </button>
        ) : <aside className="pwa-install-card" aria-label="Install Register">
          <div className="pwa-install-content">
            <span className="pwa-install-icon"><Download size={19} aria-hidden="true" /></span>
            <div className="pwa-install-copy">
              <strong>Use Register like an app</strong>
              <span>
                {isAppleMobile
                  ? 'Tap Share, then choose “Add to Home Screen”.'
                  : installPrompt
                    ? 'Add it to your device for quick access.'
                    : 'Open your browser menu and choose “Install app” or “Add to Home Screen”.'}
              </span>
            </div>
          </div>
          <div className="pwa-install-actions">
            <button type="button" className="pwa-install-dismiss" onClick={() => setInstallMinimized(true)} aria-label="Minimize install message"><Minus size={19} aria-hidden="true" /></button>
            {installPrompt && <button type="button" className="pwa-install-button" onClick={installApp}>Install</button>}
            {!installPrompt && <button type="button" className="pwa-install-dismiss" aria-label={helpOpen ? 'Hide install help' : 'Show install help'} onClick={() => setHelpOpen(value => !value)}>{helpOpen ? <X size={19} aria-hidden="true" /> : 'Help'}</button>}
          </div>
          {helpOpen && (
            <p className="pwa-install-help">
              {isAppleMobile
                ? 'In Safari, tap the Share button, scroll the menu, then tap Add to Home Screen.'
                : 'In Chrome or Edge, open the browser menu (⋮) and select Install app. On iPhone or iPad, use Safari’s Share menu and choose Add to Home Screen.'}
            </p>
          )}
        </aside>
      )}
    </>
  );
}
