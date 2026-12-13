import { createContext, useContext, useImperativeHandle, type Ref } from 'react';

import { useReducedMotion } from '@/components/motion';

// Each mounted tab owns its scroll target, including when a tab is offscreen.
export const TabScrollContext = createContext<Ref<() => void>>(null);

export function useTabScrollToTop(scroll: ((animated: boolean) => void) | null) {
  const target = useContext(TabScrollContext);
  const reducedMotion = useReducedMotion();
  useImperativeHandle(scroll ? target : null, () => () => scroll?.(!reducedMotion), [scroll, reducedMotion]);
}
