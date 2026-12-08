import React from 'react';
import { Field } from './ui.jsx';
import Select from './Select.jsx';

/**
 * Input / select builders for a form object `f`.
 *   set(k, v) changes one field; err[k] = that field's error text (shown under it).
 *
 *   const { input, select } = formFields(f, set, err);
 *   input('Name *', 'name', { maxLength: 100 })            // props go to <input>, last arg = column span
 *   select('Unit', 'uom', [[value, label], ...], 'hint')
 */
export default function formFields(f, set, err = {}) {
  return {
    input: (label, k, props = {}, span = 1) => (
      <Field label={label} span={span} hint={err[k]}><input value={f[k]} onChange={(e) => set(k, e.target.value)} {...props} /></Field>
    ),
    select: (label, k, options, hint) => (
      <Field label={label} hint={err[k] || hint}>
        <Select value={f[k]} onChange={(e) => set(k, e.target.value)}>
          {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
      </Field>
    ),
  };
}
