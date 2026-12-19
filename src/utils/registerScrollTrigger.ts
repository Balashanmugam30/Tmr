import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { registerScrollTriggerBridge } from './scrollSync';

let initialized = false;

export function ensureScrollTriggerBridge(): void {
  if (initialized) return;
  initialized = true;
  gsap.registerPlugin(ScrollTrigger);
  ScrollTrigger.config({ ignoreMobileResize: true });
  registerScrollTriggerBridge({
    update: () => ScrollTrigger.update(),
    refresh: () => {
      if (ScrollTrigger.getAll().length > 0) {
        ScrollTrigger.refresh();
      }
    },
  });
}
