import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { Crisp } from 'crisp-sdk-web';
import { useAuth } from '@/lib/auth-context';

const CRISP_WEBSITE_ID = import.meta.env.VITE_CRISP_WEBSITE_ID;

/** Routes where the Crisp floating button should be hidden. */
const HIDDEN_ROUTES = ['/miniapp', '/playground', '/onboard'];

/** Loads the Crisp chat widget and identifies logged-in users. */
export function CrispChat() {
  const { user } = useAuth();
  const { pathname } = useLocation();

  useEffect(() => {
    if (!CRISP_WEBSITE_ID) return;
    if (pathname.startsWith('/miniapp')) return;
    Crisp.configure(CRISP_WEBSITE_ID);
  }, []);

  // Show/hide Crisp button based on current route
  useEffect(() => {
    if (!CRISP_WEBSITE_ID || !Crisp.isCrispInjected()) return;
    const shouldHide = HIDDEN_ROUTES.some((r) => pathname.startsWith(r));
    if (shouldHide) {
      Crisp.chat.hide();
    } else {
      Crisp.chat.show();
    }
  }, [pathname]);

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
