// While a dry run is on, the walk goes over this flow and nothing in it can be changed: one read-only state (a
// context) that the fields and buttons themselves read (fields.jsx, ui.jsx), so no panel checks it. Text boxes are
// read-only, their words whole and selectable; everything else that changes something is off and says why. A control
// that only opens or goes somewhere is given `live`.
import { createContext, useContext } from 'react';

export const HELD_WHY = 'End the dry run first';
const HeldContext = createContext('');

/** Around the panels that change the flow: held, their fields take no change. */
export const Held = ({ held, children }) => <HeldContext.Provider value={held ? HELD_WHY : ''}>{children}</HeldContext.Provider>;

/** Why the fields here take no change, or ''. */
export const useHeld = (live = false) => { const why = useContext(HeldContext); return live ? '' : why; };

/** What a held control is given in place of its own disabled, title and class: off, with why. */
export const heldOff = (why, { disabled = false, title, className } = {}) => (why ? { disabled: true, title: why, className: (className ? className + ' ' : '') + 'ff-held' } : { disabled, title, className });

/** A panel's fields, with the line over them that says they are held. */
export function PanelBody({ children }) {
  const held = useHeld();
  return (
    <div className="ff-pbody">
      {held ? <p className="ff-hint ff-held__why" role="status">Nothing can be changed during a dry run. End it first.</p> : null}
      {children}
    </div>
  );
}
