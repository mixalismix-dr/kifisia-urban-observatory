const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function panelMotion(panel) {
  let visible = !panel.hidden;
  let animation;

  return {
    show() {
      if (visible) return;
      visible = true;
      animation?.cancel();
      panel.hidden = false;
      panel.inert = false;
      panel.removeAttribute('aria-hidden');
      if (!reducedMotion()) animation = panel.animate([
        { opacity: 0, transform: 'translateY(6px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ], { duration: 220, easing: 'cubic-bezier(.22, 1, .36, 1)' });
      animation?.finished.catch(() => {});
    },
    hide() {
      if (!visible) return;
      visible = false;
      animation?.cancel();
      panel.inert = true;
      panel.setAttribute('aria-hidden', 'true');
      if (reducedMotion()) { panel.hidden = true; return; }
      animation = panel.animate([
        { opacity: 1, transform: 'translateY(0)' },
        { opacity: 0, transform: 'translateY(6px)' },
      ], { duration: 180, easing: 'cubic-bezier(.4, 0, 1, 1)' });
      animation.finished.then(() => { if (!visible) panel.hidden = true; }).catch(() => {});
    },
  };
}
