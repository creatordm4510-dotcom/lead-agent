// Compact text description of a Prozorro tender for Claude (facts only, from API data).
const cut = (s, n) => (s && s.length > n ? s.slice(0, n) + '…' : s);

export function tenderBrief(t, lead) {
  const pe = t.procuringEntity || {};
  const lines = [
    `Номер: ${t.tenderID}`,
    `Назва: ${t.title ?? '—'}`,
    `Опис: ${cut(t.description, 1500) ?? '—'}`,
    `Процедура: ${t.procurementMethodType ?? '—'}`,
    `Очікувана вартість: ${t.value?.amount ?? '—'} ${t.value?.currency ?? ''}${t.value?.valueAddedTaxIncluded ? ' з ПДВ' : ''}`,
    `Кінець подання пропозицій: ${t.tenderPeriod?.endDate ?? '—'}`,
    `Замовник: ${pe.identifier?.legalName || pe.name || '—'} (ЄДРПОУ ${pe.identifier?.id ?? '—'}, тип: ${pe.kind ?? '—'})`,
    `Адреса замовника: ${[pe.address?.locality, pe.address?.region].filter(Boolean).join(', ') || '—'}`,
    `Місце виконання робіт: ${[lead.locality, lead.region].filter(Boolean).join(', ') || '—'}`,
    `Забезпечення пропозиції: ${t.guarantee?.amount ? `${t.guarantee.amount} ${t.guarantee.currency ?? ''}` : 'немає даних'}`,
    'Позиції:',
    ...(t.items || []).slice(0, 30).map(
      (i) =>
        `- ${cut(i.description, 300)} | CPV ${i.classification?.id ?? '—'} ${i.classification?.description ?? ''} | ${i.quantity ?? '—'} ${i.unit?.name ?? ''}` +
        (i.deliveryAddress ? ` | ${[i.deliveryAddress.locality, i.deliveryAddress.streetAddress].filter(Boolean).join(', ')}` : ''),
    ),
  ];
  const criteria = (t.criteria || []).map((c) => c.title).filter(Boolean);
  if (criteria.length) lines.push('Критерії/вимоги до учасника (назви):', ...criteria.slice(0, 40).map((c) => `- ${cut(c, 200)}`));
  const docs = (t.documents || []).filter((d) => !/p7s|signature/i.test(d.format || d.title || ''));
  if (docs.length) lines.push(`Документи в тендері: ${[...new Set(docs.map((d) => d.title))].slice(0, 20).join('; ')}`);
  return lines.join('\n');
}
