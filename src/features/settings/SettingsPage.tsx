import { useState, type FormEvent } from 'react';
import { shopService } from '../../services/shop';
import { useResource } from '../../shared/useResource';
import { ErrorMessage, Field, PageHeader, ResourceStatus } from '../../shared/ui';
import { money, parsePrice, priceInput } from '../../domain/format';

export function SettingsPage() {
  const locations = useResource(shopService.deliveryLocations);
  const [neighborhood, setNeighborhood] = useState(''),
    [fee, setFee] = useState('0,00'),
    [neighborhoodId, setNeighborhoodId] = useState<number | null>(null),
    [selected, setSelected] = useState(''),
    [street, setStreet] = useState(''),
    [streetId, setStreetId] = useState<number | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await action();
      await locations.refresh(true);
      return true;
    } catch (problem) {
      setError((problem as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function saveNeighborhood(event: FormEvent) {
    event.preventDefault();
    const amount = parsePrice(fee);
    if (amount === null || amount > 99999999) {
      setError('Informe uma taxa de entrega válida.');
      return;
    }
    if (await run(() => shopService.saveNeighborhood(neighborhoodId, neighborhood, amount))) {
      setNeighborhood('');
      setNeighborhoodId(null);
      setFee('0,00');
    }
  }
  async function saveStreet(event: FormEvent) {
    event.preventDefault();
    if (await run(() => shopService.saveStreet(streetId, Number(selected), street))) {
      setStreet('');
      setStreetId(null);
    }
  }
  const streets = locations.data?.streets.filter((item) => item.neighborhood_id === Number(selected)) ?? [];
  return <>
    <PageHeader title="Configurações" />
    <ResourceStatus {...locations} retry={locations.refresh} />
    {locations.data ? <div className="settings-delivery">
      <section className="box padded">
        <h2>Bairros de entrega</h2>
        <form onSubmit={saveNeighborhood}>
          <Field label="Nome do bairro" name="neighborhood-name">
            <input id="neighborhood-name" maxLength={80} required value={neighborhood} onChange={(event) => setNeighborhood(event.target.value)} />
          </Field>
          <Field label="Taxa de entrega (R$)" name="neighborhood-fee">
            <input id="neighborhood-fee" inputMode="decimal" required value={fee} onChange={(event) => setFee(event.target.value)} />
          </Field>
          <div className="actions">
            <button className="btn primary" disabled={busy}>{neighborhoodId ? 'Salvar bairro' : 'Adicionar bairro'}</button>
            {neighborhoodId ? <button type="button" className="btn secondary" onClick={() => { setNeighborhoodId(null); setNeighborhood(''); setFee('0,00'); }}>Cancelar</button> : null}
          </div>
        </form>
        {locations.data.neighborhoods.map((item) => <div className="row" key={item.id}>
          <div className="grow"><strong>{item.name}</strong><small>Taxa de entrega: {money(item.delivery_fee)}</small></div>
          <button className="text-btn" disabled={busy} onClick={() => { setNeighborhoodId(item.id); setNeighborhood(item.name); setFee(priceInput(item.delivery_fee)); }}>Editar</button>
          <button className="text-btn danger" disabled={busy} onClick={() => {
            if (window.confirm('Remover o bairro e suas ruas cadastradas?')) void run(async () => {
              await shopService.removeNeighborhood(item.id);
              if (selected === String(item.id)) { setSelected(''); setStreet(''); setStreetId(null); }
              if (neighborhoodId === item.id) { setNeighborhood(''); setNeighborhoodId(null); setFee('0,00'); }
            });
          }}>Remover</button>
        </div>)}
      </section>
      <section className="box padded">
        <h2>Ruas por bairro</h2>
        <Field label="Bairro" name="settings-neighborhood">
          <select id="settings-neighborhood" value={selected} onChange={(event) => { setSelected(event.target.value); setStreet(''); setStreetId(null); }}>
            <option value="">Selecione um bairro</option>
            {locations.data.neighborhoods.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </Field>
        {selected ? <>
          <form onSubmit={saveStreet}>
            <Field label="Nome da rua ou endereço" name="street-name">
              <input id="street-name" maxLength={250} required value={street} onChange={(event) => setStreet(event.target.value)} />
            </Field>
            <div className="actions">
              <button className="btn primary" disabled={busy}>{streetId ? 'Salvar rua' : 'Adicionar rua'}</button>
              {streetId ? <button type="button" className="btn secondary" onClick={() => { setStreetId(null); setStreet(''); }}>Cancelar</button> : null}
            </div>
          </form>
          {streets.map((item) => <div className="row" key={item.id}>
            <strong className="grow">{item.name}</strong>
            <button className="text-btn" disabled={busy} onClick={() => { setStreetId(item.id); setStreet(item.name); }}>Editar</button>
            <button className="text-btn danger" disabled={busy} onClick={() => {
              if (window.confirm('Remover esta rua do cadastro?')) void run(async () => {
                await shopService.removeStreet(item.id);
                if (streetId === item.id) { setStreet(''); setStreetId(null); }
              });
            }}>Remover</button>
          </div>)}
        </> : <p className="hint">Selecione um bairro para cadastrar suas ruas.</p>}
      </section>
    </div> : null}
    <ErrorMessage message={error} />
  </>;
}
