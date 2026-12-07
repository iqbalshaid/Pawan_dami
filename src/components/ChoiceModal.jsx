import React from 'react';
import { Modal } from './ui.jsx';

/**
 * Small "which one?" popup shown before an Add form opens, e.g. Sales or Purchase.
 *   <ChoiceModal title="Add Product" question="This product is for…" options={[['sales', 'Sales'], ['purchase', 'Purchase']]}
 *                onPick={(key) => …} onClose={…} />
 * Nothing is pre-selected: the user must pick one, so a record cannot land in the wrong list by accident.
 */
export default function ChoiceModal({ title, question, options, onPick, onClose }) {
  return (
    <Modal title={title} onClose={onClose}>
      <p style={{ margin: '4px 0 14px', fontWeight: 600 }}>{question}</p>
      <div className="cu-pills" style={{ marginBottom: 8 }}>
        {options.map(([key, label, hint]) => (
          <button type="button" key={key} className="cu-pill" onClick={() => onPick(key)}>
            <i />{label} {hint && <span style={{ fontWeight: 400 }}>– {hint}</span>}
          </button>
        ))}
      </div>
    </Modal>
  );
}
