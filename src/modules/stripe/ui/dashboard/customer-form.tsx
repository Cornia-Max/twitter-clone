import { useState } from 'react';
import { createCustomer, updateCustomer } from '../../engine/customers';
import { Button, Field, Input, TextArea } from '../kit/controls';
import { Modal } from '../kit/layout';
import type { Customer } from '../../engine/types';

export function CustomerForm({
  live,
  customer,
  onClose
}: {
  live: boolean;
  customer?: Customer;
  onClose: (created?: Customer) => void;
}): React.JSX.Element {
  const [name, setName] = useState(customer?.name ?? '');
  const [email, setEmail] = useState(customer?.email ?? '');
  const [phone, setPhone] = useState(customer?.phone ?? '');
  const [description, setDescription] = useState(customer?.description ?? '');
  const bad = !!email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const save = (): void => {
    const patch = {
      name: name.trim(),
      email: email.trim(),
      phone: phone.trim() || undefined,
      description: description.trim() || undefined
    };
    if (!customer) return onClose(createCustomer(live, { ...patch, country: 'US' }));
    updateCustomer(customer.id, patch);
    onClose();
  };
  return (
    <Modal
      open
      onClose={() => onClose()}
      title={customer ? 'Edit customer' : 'Create customer'}
      footer={
        <>
          <Button onClick={() => onClose()}>Cancel</Button>
          <Button kind='primary' disabled={bad || !(name.trim() || email.trim())} onClick={save}>
            {customer ? 'Update customer' : 'Add customer'}
          </Button>
        </>
      }
    >
      <div className='space-y-4'>
        <Field label='Name'>
          <Input autoFocus value={name} onChange={setName} placeholder='Jane Doe' />
        </Field>
        <Field label='Email' error={bad ? 'Enter a valid email address.' : undefined}>
          <Input type='email' value={email} onChange={setEmail} placeholder='jane@example.com' />
        </Field>
        <Field label='Phone' optional>
          <Input type='tel' value={phone} onChange={setPhone} />
        </Field>
        <Field label='Description' optional>
          <TextArea value={description} onChange={setDescription} />
        </Field>
      </div>
    </Modal>
  );
}
