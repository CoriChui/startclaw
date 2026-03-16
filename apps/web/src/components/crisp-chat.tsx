import { useEffect } from 'react';
import { Crisp } from 'crisp-sdk-web';
import { useAuth } from '@/lib/auth-context';

const CRISP_WEBSITE_ID = import.meta.env.VITE_CRISP_WEBSITE_ID;

/** Loads the Crisp chat widget and identifies logged-in users. */
export function CrispChat() {
  const { user } = useAuth();

  useEffect(() => {
    if (!CRISP_WEBSITE_ID) return;
    // Don't load Crisp in Mini App routes
    if (window.location.pathname.startsWith('/miniapp')) return;
    Crisp.configure(CRISP_WEBSITE_ID);
  }, []);

  useEffect(() => {
    if (!CRISP_WEBSITE_ID || !Crisp.isCrispInjected()) return;

    if (user) {
      Crisp.user.setEmail(user.email);
      if (user.name) {
        Crisp.user.setNickname(user.name);
      }
    } else {
      Crisp.session.reset();
    }
  }, [user]);

  return null;
}

/** Programmatically open the Crisp chat widget. */
export function openCrispChat() {
  if (CRISP_WEBSITE_ID && Crisp.isCrispInjected()) {
    Crisp.chat.open();
  }
}
