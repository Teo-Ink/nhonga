// What a listing's fields are called on its page (CAT-02). The API stores short
// names ("combustivel"); fields a seller typed freely are shown as they are.
const LABELS: Record<string, string> = {
  marca: 'Marca',
  modelo: 'Modelo',
  armazenamento: 'Memória',
  bateria: 'Saúde da bateria',
  tipo: 'Tipo',
  para: 'Para',
  autenticidade: 'Original ou inspirado',
  volume: 'Volume',
  tamanho: 'Tamanho',
  ano: 'Ano',
  km: 'Quilometragem',
  combustivel: 'Combustível',
  caixa: 'Caixa',
  negocio: 'Tipo',
  quartos: 'Quartos',
  area: 'Área',
  categoria_servico: 'Tipo de serviço',
  zona: 'Zona',
  data: 'Data',
};
const UNITS: Record<string, string> = { bateria: '%', volume: ' ml', km: ' km', area: ' m²' };

export function specLabel(key: string): string {
  return LABELS[key] ?? key;
}

/** The unit is added only to plain numbers: "100" → "100 ml". */
export function specValue(key: string, value: string): string {
  const unit = UNITS[key];
  if (!unit || !/^\d+$/.test(value.trim())) return value;
  return `${value.trim().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}${unit}`;
}
