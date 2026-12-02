/**
 * The answers of DGEG's fuel price portal (`precoscombustiveis.dgeg.gov.pt`),
 * read from real responses (`sondar: fuel_dgeg_detail`, 2 December 2026).
 * Every answer is wrapped as `{ status, mensagem, resultado }`.
 */
export interface DgegAnswer<T> {
  status: boolean;
  mensagem: string;
  resultado: T;
}

/** A row of `PesquisarPostos`: one station and one fuel's price. */
export interface DgegStationRow {
  Id: number;
  Nome: string;
  Marca: string | null;
  Latitude: number;
  Longitude: number;
  Combustivel: string;
  /** "1,699 €" */
  Preco: string;
  /** "2026-11-26 09:25", Portuguese time */
  DataAtualizacao: string;
}

/** `GetDadosPosto?id=`: one station with every fuel it sells. */
export interface DgegStationDetail {
  Nome: string;
  Marca: string | null;
  Combustiveis: {
    TipoCombustivel: string;
    /** "1,898 €/litro" */
    Preco: string;
    DataAtualizacao: string;
  }[] | null;
}
