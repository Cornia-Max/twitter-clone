import { useState } from 'react';
import { createPrice, createProduct, updateProduct } from '../../engine/catalog';
import { Button, Field, Input, TextArea } from '../kit/controls';
import { ImagePicker } from '../kit/image-picker';
import { Modal } from '../kit/layout';
import { newPriceDraft, PriceFields, priceOf } from './price-fields';
import type { Product } from '../../engine/types';

export function ProductForm({
  live,
  product,
  onClose
}: {
  live: boolean;
  product?: Product;
  onClose: (made?: Product) => void;
}): React.JSX.Element {
  const [name, setName] = useState(product?.name ?? '');
  const [description, setDescription] = useState(product?.description ?? '');
  const [imageUrl, setImage] = useState(product?.imageUrl);
  const [draft, setDraft] = useState(newPriceDraft);
  const price = priceOf(draft);
  const save = (): void => {
    const patch = { name: name.trim(), description: description.trim(), imageUrl };
    if (product) {
      updateProduct(product.id, patch);
      return onClose();
    }
    onClose(createProduct(live, patch, price ?? undefined));
  };
  return (
    <Modal
      open
      onClose={() => onClose()}
      title={product ? 'Edit product' : 'Add a product'}
      footer={
        <>
          <Button onClick={() => onClose()}>Cancel</Button>
          <Button kind='primary' disabled={!name.trim() || (!product && !price)} onClick={save}>
            {product ? 'Update product' : 'Add product'}
          </Button>
        </>
      }
    >
      <div className='space-y-4'>
        <Field label='Name' hint='Name of the product or service, visible to customers.'>
          <Input autoFocus maxLength={250} value={name} onChange={setName} />
        </Field>
        <Field
          label='Description'
          optional
          hint='Appears at checkout, on the customer portal, and in quotes.'
        >
          <TextArea maxLength={2000} value={description} onChange={setDescription} />
        </Field>
        <div>
          <p className='mb-1.5 text-[14px] font-medium'>
            Image <span className='font-normal text-[#818da0]'>(optional)</span>
          </p>
          <ImagePicker url={imageUrl} onChange={setImage} />
        </div>
        {!product && (
          <>
            <hr className='border-[#ebeef1]' />
            <PriceFields live={live} draft={draft} onChange={setDraft} />
          </>
        )}
      </div>
    </Modal>
  );
}

export function PriceForm({
  product,
  onClose
}: {
  product: Product;
  onClose: () => void;
}): React.JSX.Element {
  const [draft, setDraft] = useState(newPriceDraft);
  const price = priceOf(draft);
  return (
    <Modal
      open
      onClose={onClose}
      title='Add another price'
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            kind='primary'
            disabled={!price}
            onClick={() => {
              createPrice(product.live, product.id, price!);
              onClose();
            }}
          >
            Create price
          </Button>
        </>
      }
    >
      <PriceFields live={product.live} draft={draft} onChange={setDraft} />
      <Field
        label='Price description'
        optional
        hint='Use to organize your prices. Not shown to customers.'
        className='mt-4'
      >
        <Input value={draft.nickname} onChange={(nickname) => setDraft({ ...draft, nickname })} />
      </Field>
    </Modal>
  );
}
