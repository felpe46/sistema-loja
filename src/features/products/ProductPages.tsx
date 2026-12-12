import { useCallback, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { shopService } from '../../services/shop';
import { useResource } from '../../shared/useResource';
import { BackLink, ErrorMessage, Field, Modal, PageHeader, ResourceStatus } from '../../shared/ui';
import { money, parsePrice, priceInput } from '../../domain/format';
import { ProductBrowser } from './ProductBrowser';
import type { Product } from '../../domain/models';
export function ProductsPage() {
  const resource = useResource(shopService.products);
  return (
    <>
      <PageHeader title="Cardápio">
        <Link className="btn primary" to="/cardapio/novo">
          ＋ Adicionar produto
        </Link>
      </PageHeader>
      <ResourceStatus {...resource} retry={resource.refresh} />
      {resource.data ? (
        <ProductBrowser
          products={resource.data}
          action={(product) => (
            <Link className="btn secondary" to={'/cardapio/' + product.id}>
              Ver produto
            </Link>
          )}
        />
      ) : null}
    </>
  );
}
export function ProductDetailPage() {
  const { id } = useParams(),
    navigate = useNavigate();
  const loader = useCallback(() => shopService.product(Number(id)), [id]);
  const resource = useResource(loader),
    [confirm, setConfirm] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function remove() {
    setBusy(true);
    try {
      await shopService.deleteProduct(Number(id));
      navigate('/cardapio');
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const product = resource.data;
  return (
    <>
      <PageHeader title={product?.name || 'Produto'}>
        <BackLink to="/cardapio" />
      </PageHeader>
      <ResourceStatus {...resource} retry={resource.refresh} />
      {product ? (
        <section className="box padded">
          <p>{product.category}</p>
          <h2>{money(product.price)}</h2>
          <p className="hint">
            {product.stock_enabled
              ? 'Estoque disponível: ' + product.stock
              : 'Controle de estoque desativado'}
          </p>
          <div className="actions">
            <Link className="btn primary" to={'/cardapio/' + product.id + '/editar'}>
              Editar produto
            </Link>
            <button className="btn secondary danger" onClick={() => setConfirm(true)}>
              Remover produto
            </button>
          </div>
        </section>
      ) : null}
      {confirm ? (
        <Modal
          title="Remover produto"
          onClose={() => {
            if (!busy) setConfirm(false);
          }}
        >
          <div className="dialog-body">
            <p>
              Remover {product?.name} do cardápio? Os pedidos existentes conservarão seus itens e preços.
            </p>
            <ErrorMessage message={error} />
          </div>
          <footer className="dialog-foot">
            <button className="btn secondary" onClick={() => setConfirm(false)} disabled={busy}>
              Cancelar
            </button>
            <button className="btn primary" onClick={() => void remove()} disabled={busy}>
              Confirmar remoção
            </button>
          </footer>
        </Modal>
      ) : null}
    </>
  );
}
export function ProductFormPage() {
  const { id } = useParams();
  const loader = useCallback(
    async () => ({
      products: await shopService.products(),
      product: id ? await shopService.product(Number(id)) : null,
    }),
    [id],
  );
  const resource = useResource(loader);
  return (
    <>
      <PageHeader title={id ? 'Editar produto' : 'Adicionar produto'}>
        <BackLink to="/cardapio" />
      </PageHeader>
      <ResourceStatus {...resource} retry={resource.refresh} />
      {resource.data ? (
        <ProductForm
          key={id || 'new'}
          product={resource.data.product}
          products={resource.data.products}
        />
      ) : null}
    </>
  );
}
export function ProductForm({
  product,
  products = [],
}: {
  product: Product | null;
  products?: Product[];
}) {
  const navigate = useNavigate(),
    [name, setName] = useState(product?.name || ''),
    [category, setCategory] = useState(product?.category || ''),
    [price, setPrice] = useState(product ? priceInput(product.price) : '');
  const [errors, setErrors] = useState<Record<string, string>>({}),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function save(event: FormEvent) {
    event.preventDefault();
    const next: Record<string, string> = {},
      value = parsePrice(price);
    if (!name.trim()) next.name = 'Informe o nome do produto.';
    if (!category.trim()) next.category = 'Informe a categoria.';
    if (value === null || value <= 0) next.price = 'Informe um preço maior que zero.';
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    setError('');
    try {
      await shopService.saveProduct(product?.id ?? null, { name, category, price: value });
      navigate('/cardapio');
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="box padded form-panel" onSubmit={save} noValidate>
      <Field label="Nome do produto" name="product-name" error={errors.name}>
        <input
          id="product-name"
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          aria-describedby={errors.name ? 'product-name-error' : undefined}
        />
      </Field>
      <Field label="Categoria" name="product-category" error={errors.category}>
        <input
          id="product-category"
          list="category-options"
          value={category}
          maxLength={50}
          onChange={(e) => setCategory(e.target.value)}
          aria-describedby={errors.category ? 'product-category-error' : undefined}
        />
        <datalist id="category-options">
          {[...new Set(products.map((p) => p.category))].map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </Field>
      <Field label="Preço de balcão (R$)" name="product-price" error={errors.price}>
        <input
          id="product-price"
          inputMode="decimal"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          aria-describedby={errors.price ? 'product-price-error' : undefined}
        />
      </Field>
      <ErrorMessage message={error} />
      <div className="actions">
        <BackLink to="/cardapio" />
        <button className="btn primary" disabled={busy}>
          {busy ? 'Salvando…' : 'Salvar produto'}
        </button>
      </div>
    </form>
  );
}
