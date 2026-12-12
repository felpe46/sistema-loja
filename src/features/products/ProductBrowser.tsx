import { useId, useRef, useState, type ReactNode } from 'react';
import type { Product } from '../../domain/models';
import { money, normalize } from '../../domain/format';
import { Empty } from '../../shared/ui';
export function ProductBrowser({
  products,
  action,
  compact = false,
}: {
  products: Product[];
  action: (product: Product) => ReactNode;
  compact?: boolean;
}) {
  const [search, setSearch] = useState(''),
    [category, setCategory] = useState('');
  const scroller = useRef<HTMLDivElement>(null),
    navigation = useRef<HTMLDivElement>(null),
    sections = useRef(new Map<string, HTMLElement>()),
    prefix = useId();
  const filtered = products.filter((product) =>
    normalize(product.name + ' ' + product.category).includes(normalize(search)),
  );
  const categories = [...new Set(filtered.map((product) => product.category))];
  function jump(value: string) {
    setCategory(value);
    const section = sections.current.get(value),
      container = scroller.current;
    if (compact && container && section) {
      container.scrollTo({
        top:
          container.scrollTop +
          section.getBoundingClientRect().top -
          container.getBoundingClientRect().top -
          (navigation.current?.offsetHeight ?? 0) -
          8,
        behavior: 'instant',
      });
    } else section?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }
  return (
    <div ref={scroller} className={compact ? 'order-catalog-scroll' : 'menu-page'}>
      <div ref={navigation} className={compact ? 'order-menu-navigation' : 'menu-navigation'}>
        <select
          aria-label="Ir para uma categoria"
          value={categories.includes(category) ? category : ''}
          onChange={(event) => jump(event.target.value)}
        >
          <option value="">Lista de categorias</option>
          {categories.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        <label className="search">
          <span aria-hidden="true">⌕</span>
          <input
            aria-label="Buscar produto ou categoria"
            placeholder="Buscar produto ou categoria"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        {!compact ? <span className="count">{filtered.length} produtos</span> : null}
      </div>
      {categories.map((name, index) => (
        <section
          key={name}
          ref={(element) => {
            if (element) sections.current.set(name, element);
            else sections.current.delete(name);
          }}
          className={compact ? 'order-menu-section' : 'box menu-section'}
          aria-labelledby={prefix + index}
        >
          <header className="menu-section-head">
            <h2 id={prefix + index}>{name}</h2>
          </header>
          {filtered
            .filter((product) => product.category === name)
            .map((product) => (
              <div className={compact ? 'line' : 'row'} key={product.id}>
                <div className="grow">
                  <strong>{product.name}</strong>
                  <small>
                    {money(product.price)}
                    {product.stock_enabled ? ' · Disponível: ' + product.stock : ''}
                  </small>
                </div>
                {action(product)}
              </div>
            ))}
        </section>
      ))}
      {!filtered.length ? (
        <Empty title={products.length ? 'Nenhum produto encontrado' : 'Cardápio vazio'}>
          {products.length ? 'Tente outro nome ou categoria.' : 'Cadastre produtos para começar.'}
        </Empty>
      ) : null}
    </div>
  );
}
