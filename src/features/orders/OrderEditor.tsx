import { useCallback, useContext, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { DraftItem, Order, OrderType, Product } from '../../domain/models';
import { defaultOrderType, orderBoardUrl, orderType } from '../../domain/order-type';
import { shopService } from '../../services/shop';
import { useResource } from '../../shared/useResource';
import { useOrderResource } from './useOrderUpdates';
import { BackLink, Empty, ErrorMessage, Field, PageHeader, ResourceStatus } from '../../shared/ui';
import { money, normalize, parsePrice } from '../../domain/format';
import { ProductBrowser } from '../products/ProductBrowser';
import { LoadOrderPrintDialog } from './OrderPrintDialog';
import { ItemForm } from './ItemForm';
import { SessionContext } from '../auth/session-context';
import { ApiError } from '../../services/http';
import { readSalaoDraft, writeSalaoDraft, type SalaoAttempt } from './salao-draft';
import { PrintJobs } from './PrintJobs';

export function OrderEditor() {
  const [params] = useSearchParams();
  const { id } = useParams();
  const userId = useContext(SessionContext)?.state.session?.user?.id;
  const orderLoader = useCallback((signal: AbortSignal) =>
    id ? shopService.order(Number(id), signal) : Promise.resolve(null), [id]);
  const existing = useResource(orderLoader);
  if (id && !existing.data) return <ResourceStatus {...existing} retry={existing.refresh} />;
  const order = existing.data ?? undefined;
  const type = order?.order_type ?? orderType(params.get('tipo'), defaultOrderType());
  const target = order ? order.id + '-' + order.opened : 'novo-' + type;
  const storageKey = userId ? 'comanda-salao-v1:' + userId + ':' + target : '';
  return <OrderForm key={target + ':' + userId} initialType={type} order={order} storageKey={storageKey} />;
}

function OrderForm({ initialType, order, storageKey }: {
  initialType: OrderType; order?: Order; storageKey: string;
}) {
  const id = order?.id;
  const navigate = useNavigate(),
    resource = useOrderResource(shopService.state);
  const [draft] = useState(() => readSalaoDraft(storageKey));
  const [attempt, setAttempt] = useState<SalaoAttempt | null>(draft?.attempt ?? null);
  const [step, setStep] = useState<'items' | 'customer'>(draft?.step ?? 'items'),
    [type, setType] = useState<OrderType>(draft ? 'salao' : initialType),
    [phone, setPhone] = useState(''),
    [paymentMethod, setPaymentMethod] = useState(''),
    [deliveryChange, setDeliveryChange] = useState(''),
    [neighborhood, setNeighborhood] = useState(''),
    [street, setStreet] = useState(''),
    [number, setNumber] = useState(''),
    [complement, setComplement] = useState(''),
    [customer, setCustomer] = useState(draft?.customer ?? ''),
    [items, setItems] = useState<DraftItem[]>(draft?.items ?? []),
    [editing, setEditing] = useState<{ product: Product; item?: DraftItem } | null>(null);
  const [createdOrder, setCreatedOrder] = useState<{ id: number; order_number?: number; print_job?: number } | null>(null),
    [printing, setPrinting] = useState(false);
  const [error, setError] = useState(''),
    [nameError, setNameError] = useState(''),
    [busy, setBusy] = useState(false);
  const phoneRef = useRef('');
  const saving = useRef(false);
  const typeRef = useRef(type);
  const loadLocations = useCallback((signal: AbortSignal) => !id && type === 'delivery'
    ? shopService.deliveryLocations(signal) : Promise.resolve(null), [id, type]);
  const locations = useResource(loadLocations);
  useEffect(() => {
    if (type === 'salao' && !createdOrder) writeSalaoDraft(storageKey, { customer, items, step, attempt });
  }, [type, createdOrder, storageKey, customer, items, step, attempt]);
  const [matchedPhone, setMatchedPhone] = useState(''),
    [lookupNotice, setLookupNotice] = useState('');
  const total = items.reduce((sum, item) => sum + item.price * item.qty, 0);
  const selectedNeighborhood = locations.data?.neighborhoods.find((item) => item.id === Number(neighborhood));
  const deliveryFee = !id && step === 'customer' && type === 'delivery' ? selectedNeighborhood?.delivery_fee ?? 0 : 0;
  const similar =
    resource.data?.orders.filter(
      (order) => order.order_type === type &&
        customer.trim() && normalize(order.customer).includes(normalize(customer)),
    ) ?? [];
  async function lookupCustomer() {
    const key = phone.replace(/\D/g, '');
    if (type !== 'delivery' || key.length < 10 || key.length > 11 || key === matchedPhone) return;
    try {
      const result = (await shopService.deliveryCustomer(key)).customer;
      if (typeRef.current !== 'delivery' || phoneRef.current.replace(/\D/g, '') !== key) return;
      setMatchedPhone(result ? key : '');
      if (!result) {
        setLookupNotice('');
        return;
      }
      setCustomer(result.name);
      const area = locations.data?.neighborhoods.find((item) =>
        normalize(item.name) === normalize(result.neighborhood));
      setNeighborhood(area ? String(area.id) : !locations.data && result.neighborhood_id
        ? String(result.neighborhood_id) : '');
      setStreet(result.address);
      setNumber(result.number);
      setComplement(result.complement);
      setLookupNotice(area
        ? 'Endereço encontrado pelo telefone. Confira os dados antes de abrir o pedido.'
        : 'Endereço encontrado. Selecione um bairro disponível para concluir.');
    } catch (problem) {
      setLookupNotice((problem as Error).message);
    }
  }
  const saveItem = useCallback(
    (value: { qty: number; notes: string }) => {
      if (!editing) return;
      const current = editing.item;
      const next = {
        key: current?.key ?? String(Date.now()) + '-' + Math.random(),
        product: editing.product.id,
        name: editing.product.name,
        price: current?.price ?? editing.product.price,
        qty: value.qty,
        notes: value.notes.trim(),
      };
      const base = items.filter((item) => item.key !== current?.key);
      const existing = base.find(
        (item) =>
          item.product === next.product && item.price === next.price && item.notes === next.notes,
      );
      if (existing && existing.qty + next.qty > 999) throw Error('Limite de 999 unidades por item.');
      setItems(
        existing
          ? base.map((item) =>
              item.key === existing.key ? { ...item, qty: item.qty + next.qty } : item,
            )
          : [...base, next],
      );
    },
    [editing, items],
  );
  function chooseType(next: OrderType) {
    typeRef.current = next;
    setType(next);
    setError('');
  }

  async function sendSalao(current: SalaoAttempt) {
    if (saving.current) return;
    saving.current = true;
    setAttempt(current);
    writeSalaoDraft(storageKey, { customer, items, step, attempt: current });
    setBusy(true);
    setError('');
    try {
      if (id) {
        const result = await shopService.addItems(id, current.data, current.key);
        writeSalaoDraft(storageKey, null);
        navigate('/pedidos/' + result.id + '?comanda=' + result.print_job);
      } else {
        const result = await shopService.createOrder(current.data, current.key);
        writeSalaoDraft(storageKey, null);
        setCreatedOrder(result);
      }
    } catch (problem) {
      if (problem instanceof ApiError && [400, 404, 409, 422].includes(problem.status)) {
        setAttempt(null);
        writeSalaoDraft(storageKey, { customer, items, step, attempt: null });
        void resource.refresh(true);
      }
      setError((problem as Error).message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving.current) return;
    if (!items.length) {
      setError('Adicione pelo menos um produto.');
      return;
    }
    if (!id && step === 'items') {
      setStep('customer');
      setError('');
      return;
    }
    if (!id && !customer.trim()) {
      setNameError('Informe o nome do cliente.');
      return;
    }
    if (!id && type === 'delivery' && (!phone.trim() || !selectedNeighborhood || !street.trim() || !number.trim())) {
      setError('Informe telefone, bairro, endereço e número para a entrega.');
      return;
    }
    if (!id && type === 'delivery' && !paymentMethod) {
      setError('Selecione a forma de pagamento do delivery.');
      return;
    }
    const change = paymentMethod === 'Dinheiro' && type === 'delivery' && deliveryChange.trim()
      ? parsePrice(deliveryChange) : 0;
    if (!id && (change === null || change > 99999999)) {
      setError('Informe um valor de troco válido.');
      return;
    }
    if (type === 'salao') {
      const key = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
        byte.toString(16).padStart(2, '0')).join('');
      await sendSalao({
        key,
        data: {
          order_type: 'salao',
          customer,
          ...(order ? { opened: order.opened } : {}),
          items: items.map(({ product, price, qty, notes }) => ({ product, price, qty, notes })),
        },
      });
      return;
    }
    setBusy(true);
    setError('');
    setNameError('');
    try {
      const data = {
        customer,
        order_type: type, delivery_payment_method: type === 'delivery' ? paymentMethod : '', delivery_change: change,
        delivery_phone: phone, neighborhood_id: Number(neighborhood),
        delivery_address: street, delivery_number: number, delivery_complement: complement,
        ...(type === 'delivery' && selectedNeighborhood ? { delivery_fee: selectedNeighborhood.delivery_fee } : {}),
        items: items.map(({ product, price, qty, notes }) => ({ product, price, qty, notes })),
      };
      if (id) {
        const result = await shopService.addItems(Number(id), data);
        navigate('/pedidos/' + result.id);
      } else {
        const result = await shopService.createOrder(data);
        setCreatedOrder(result);
      }
    } catch (problem) {
      setError((problem as Error).message);
      void resource.refresh(true);
      if (type === 'delivery') void locations.refresh(true);
    } finally {
      setBusy(false);
    }
  }
  if (createdOrder !== null) return <>
    <PageHeader title={type === 'salao' ? 'Pedido confirmado' : 'Pedido criado'} eyebrow="Atendimento">
      <BackLink to={orderBoardUrl(type)} label="Voltar aos pedidos" />
    </PageHeader>
    <section className="box padded">
      <p className="notice" role="status">Pedido #{createdOrder.order_number ?? createdOrder.id} de {customer.trim()}
        {type === 'salao' ? ' confirmado. Comanda na fila da loja.' : ' criado com sucesso.'}</p>
      <div className="actions">
        {type === 'salao'
          ? <button className="btn primary" type="button" onClick={() => {
            setItems([]); setCustomer(''); setStep('items'); setAttempt(null); setCreatedOrder(null);
          }}>Novo pedido do Salão</button>
          : <button type="button" className="btn primary" onClick={() => setPrinting(true)}>Imprimir comanda</button>}
        <Link className="btn secondary" to={'/pedidos/' + createdOrder.id}>Ver pedido</Link>
      </div>
    </section>
    {type === 'salao' ? <PrintJobs orderId={createdOrder.id} /> : null}
    {printing ? <LoadOrderPrintDialog id={createdOrder.id} onClose={() => setPrinting(false)} /> : null}
  </>;
  if (attempt) return <>
    <PageHeader title={busy ? 'Confirmando pedido' : 'Confirme o resultado do envio'} eyebrow="Salão" />
    <section className="box padded">
      <p role="status">{busy ? 'Aguarde a confirmação do servidor.' : 'A tentativa foi guardada. Retome o envio para confirmar o resultado.'}</p>
      <ErrorMessage message={error} />
      <button type="button" className="btn primary" disabled={busy} onClick={() => void sendSalao(attempt)}>
        {busy ? 'Enviando…' : 'Retomar envio'}
      </button>
    </section>
  </>;
  return (
    <>
      <PageHeader title={id ? 'Adicionar produtos' : 'Novo pedido'} eyebrow="Atendimento">
        {!id && step === 'customer'
          ? <button type="button" className="btn secondary" onClick={() => setStep('items')}>Voltar</button>
          : <BackLink to={id ? '/pedidos/' + id : orderBoardUrl(type)} />}
      </PageHeader>
      <ResourceStatus
        loading={resource.loading && !resource.data}
        error={resource.error}
        retry={resource.refresh}
      />
      {resource.data ? (
        <form onSubmit={save} className={'box padded order-editor' + (step === 'customer' ? ' checkout-editor' : '') +
          (type === 'salao' ? ' salao-editor' : '')} noValidate>
          {!id && step === 'customer' ? (
            <>
              <h2>Dados do pedido</h2>
              <fieldset className="fulfillment-options">
                <legend>Tipo de atendimento</legend>
                <label className={type === 'delivery' ? 'fulfillment-option selected' : 'fulfillment-option'}>
                  <input type="radio" name="order-type" value="delivery" checked={type === 'delivery'} onChange={() => chooseType('delivery')} />
                  <span><strong>Entregar no endereço</strong><small>Pedido para delivery</small></span>
                </label>
                <label className={type === 'local' ? 'fulfillment-option selected' : 'fulfillment-option'}>
                  <input type="radio" name="order-type" value="local" checked={type === 'local'} onChange={() => chooseType('local')} />
                  <span><strong>Retirada</strong><small>Cliente retira na loja</small></span>
                </label>
                <label className={type === 'salao' ? 'fulfillment-option selected' : 'fulfillment-option'}>
                  <input type="radio" name="order-type" value="salao" checked={type === 'salao'} onChange={() => chooseType('salao')} />
                  <span><strong>Salão</strong><small>Consumo na loja</small></span>
                </label>
              </fieldset>
              <Field label="Nome do cliente" name="customer" error={nameError}>
                <input
                  id="customer"
                  value={customer}
                  onChange={(e) => { setCustomer(e.target.value); setNameError(''); }}
                  maxLength={80}
                  autoComplete="off"
                  aria-describedby={nameError ? 'customer-error' : undefined}
                />
              </Field>
              {type === 'salao' ? <details className="salao-review">
                <summary>Revisar itens</summary>
                {items.map((item) => <div className="cart-line" key={item.key}>
                  <div className="grow"><strong>{item.qty} × {item.name}</strong>
                    {item.notes ? <p className="item-note">{item.notes}</p> : null}</div>
                  <b>{money(item.price * item.qty)}</b>
                </div>)}
              </details> : null}
              {type === 'delivery' ? <>
                <Field label="Telefone" name="delivery-phone"><input id="delivery-phone" type="tel" maxLength={40} value={phone}
                  onChange={(event) => {
                    const next = event.target.value;
                    if (matchedPhone && next.replace(/\D/g, '') !== matchedPhone) {
                      setMatchedPhone('');
                      setCustomer('');
                      setNeighborhood('');
                      setStreet('');
                      setNumber('');
                      setComplement('');
                      setLookupNotice('');
                    }
                    phoneRef.current = next;
                    setPhone(next);
                  }}
                  onBlur={() => void lookupCustomer()} /></Field>
                {lookupNotice ? <p role="status" className="hint">{lookupNotice}</p> : null}
                <ResourceStatus {...locations} retry={locations.refresh} />
                {locations.data ? <>
                  <Field label="Bairro" name="delivery-neighborhood">
                    <select id="delivery-neighborhood" value={neighborhood} onChange={(event) => setNeighborhood(event.target.value)}>
                      <option value="">Selecione o bairro</option>
                      {locations.data.neighborhoods.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                  </Field>
                  {selectedNeighborhood ? <p className="hint">Taxa de entrega: {money(selectedNeighborhood.delivery_fee)}</p> : null}
                  {!locations.data.neighborhoods.length ? <p className="hint">Peça ao administrador para cadastrar os bairros em Configurações.</p> : null}
                  <div className="delivery-address-fields">
                    <Field label="Endereço" name="delivery-address">
                      <input id="delivery-address" placeholder="Digite a rua" maxLength={250} value={street}
                        onChange={(event) => setStreet(event.target.value)} list="delivery-streets" />
                      <datalist id="delivery-streets">
                        {locations.data.streets.filter((item) => item.neighborhood_id === Number(neighborhood)).map((item) =>
                          <option key={item.id} value={item.name} />)}
                      </datalist>
                    </Field>
                    <Field label="Número" name="delivery-number"><input id="delivery-number" maxLength={40} value={number} onChange={(event) => setNumber(event.target.value)} /></Field>
                  </div>
                </> : null}
                <Field label="Complemento (opcional)" name="delivery-complement"><input id="delivery-complement" maxLength={250} value={complement} onChange={(event) => setComplement(event.target.value)} /></Field>
                <Field label="Forma de pagamento" name="delivery-payment-method">
                  <select id="delivery-payment-method" required value={paymentMethod} onChange={(event) => {
                    setPaymentMethod(event.target.value); setDeliveryChange(''); setError('');
                  }}>
                    <option value="">Selecione a forma de pagamento</option>
                    <option value="Pix">Pix</option>
                    <option value="Dinheiro">Dinheiro</option>
                    <option value="Cartão">Cartão</option>
                  </select>
                </Field>
                {paymentMethod === 'Dinheiro' ? <>
                  <Field label="Troco (R$)" name="delivery-change">
                    <input id="delivery-change" inputMode="decimal" placeholder="0,00" value={deliveryChange}
                      onChange={(event) => { setDeliveryChange(event.target.value); setError(''); }} />
                  </Field>
                  <p className="hint">Informe o valor a devolver ao cliente. Deixe em branco se não precisar de troco.</p>
                </> : null}
              </> : null}
              {type !== 'delivery' && similar.length ? (
                <div className="similar">
                  <strong>Pedidos já abertos</strong>
                  {similar.map((order) => (
                    <Link key={order.id} className="report-row" to={'/pedidos/' + order.id}>
                      {order.customer} · #{order.order_number ?? order.id} <b>{money(order.balance)}</b>
                    </Link>
                  ))}
                  <small>Continue para abrir outro pedido com esse nome.</small>
                </div>
              ) : null}
            </>
          ) : null}
          {step === 'items' ? <div className="editor-columns">
            <section>
              <h2>Cardápio</h2>
              <ProductBrowser
                products={resource.data.products}
                compact
                action={(product) => (
                  <button
                    type="button"
                    className="icon-btn product-add"
                    aria-label={'Adicionar ' + product.name}
                    onClick={() => setEditing({ product })}
                  >
                    ＋
                  </button>
                )}
              />
            </section>
            <section className="cart-summary">
              <h2>Itens selecionados</h2>
              {items.length ? (
                items.map((item) => (
                  <div key={item.key} className="cart-line">
                    <div className="grow">
                      <strong>
                        {item.qty} × {item.name}
                      </strong>
                      {item.notes ? <p className="item-note">{item.notes}</p> : null}
                      <div className="cart-actions">
                        <button
                          type="button"
                          className="text-btn"
                          onClick={() => {
                            const product = resource.data?.products.find(
                              (product) => product.id === item.product,
                            );
                            if (product) setEditing({ product, item });
                          }}
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          className="text-btn danger"
                          onClick={() => setItems(items.filter((value) => value.key !== item.key))}
                        >
                          Remover
                        </button>
                      </div>
                    </div>
                    <b>{money(item.price * item.qty)}</b>
                  </div>
                ))
              ) : (
                <Empty title="Selecione os produtos" />
              )}
            </section>
          </div>
          : null}
          <ErrorMessage message={error} />
          <footer className="editor-footer">
            <div>
              <small>{type === 'delivery' && step === 'customer' ? 'Quantidade e total com entrega' : 'Quantidade e valor'}</small>
              <strong>
                {items.reduce((sum, item) => sum + item.qty, 0)} · {money(total + deliveryFee)}
              </strong>
            </div>
            {step === 'customer' ? <button type="button" className="btn secondary" onClick={() => setStep('items')}>Voltar aos produtos</button> : null}
            <button className="btn primary" disabled={busy || !items.length}>
              {busy ? 'Salvando…' : id ? 'Adicionar ao pedido' : step === 'items' ? 'Continuar'
                : type === 'salao' ? 'Confirmar pedido' : 'Abrir pedido'}
            </button>
          </footer>
        </form>
      ) : null}
      {editing ? (
        <ItemForm
          name={editing.product.name}
          qty={editing.item?.qty}
          notes={editing.item?.notes}
          onSave={saveItem}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </>
  );
}
