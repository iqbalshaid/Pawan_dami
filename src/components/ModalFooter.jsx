import React from 'react';

/**
 * Cancel + Save buttons for a Modal footer.
 *   <Modal footer={<ModalFooter onClose={close} onSave={save} disabled={!valid} label="Save Product" />}>
 *   danger = red button (e.g. "Delete User").
 */
export default function ModalFooter({ onClose, onSave, disabled, label = 'Save', danger }) {
  return (
    <>
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className={`btn ${danger ? 'danger' : 'primary'}`} disabled={disabled} onClick={onSave}>{label}</button>
    </>
  );
}
