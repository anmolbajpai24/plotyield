import { useSyncExternalStore } from 'react';
import './mode.css';

/** The workspace has two modes: Edit plot (map, inputs and rule results) and Explore 3D (the design result). */
export type WorkspaceMode = 'edit' | 'explore';

const EVENT = 'workspace-mode';
const read = (): WorkspaceMode => (typeof location !== 'undefined' && location.hash === '#explore' ? 'explore' : 'edit');

export function setWorkspaceMode(mode: WorkspaceMode) {
  if (read() === mode) return;
  // The URL keeps the mode (#explore) so a reload or a shared link opens the same view.
  history.replaceState(history.state, '', `${location.pathname}${location.search}${mode === 'explore' ? '#explore' : ''}`);
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener('hashchange', cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener('hashchange', cb);
  };
}

export const useWorkspaceMode = () => useSyncExternalStore(subscribe, read, (): WorkspaceMode => 'edit');

export function ModeSwitch({ testIdPrefix = 'mode', className = '' }: { testIdPrefix?: string; className?: string }) {
  const mode = useWorkspaceMode();
  return (
    <div className={`mode-switch ${className}`} role="group" aria-label="Workspace mode">
      <button type="button" aria-pressed={mode === 'edit'} data-testid={`${testIdPrefix}-edit`} onClick={() => setWorkspaceMode('edit')}>
        Edit plot
      </button>
      <button type="button" aria-pressed={mode === 'explore'} data-testid={`${testIdPrefix}-explore`} onClick={() => setWorkspaceMode('explore')}>
        Explore 3D
      </button>
    </div>
  );
}
