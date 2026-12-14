import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export interface ReporteSeparacionFiltros {
  desde?: string | null;
  hasta?: string | null;
  idProyecto?: number | null;
  idVendedorAsociado?: number | null;
  incluirAnuladas?: boolean;
}

export interface ReporteSeparacionResumen {
  lotes: number;
  separaciones: number;
  vencidas: number;
  porVencer: number;
  externas: number;
  montoUsd: number;
  montoPen: number;
}

export interface ReporteSeparacionFila {
  idSeparacion: number;
  numero: string;
  fechaSeparacion: string;
  fechaVence: string | null;
  diasRestantes: number | null;
  plazoDias?: number | null;
  programa: string;
  manzana: string;
  numeroLote: string;
  areaM2?: number | null;
  precio?: number | null;
  inicial?: number | null;
  numCuotas?: number | null;
  cliente: string;
  documento: string;
  telefono: string;
  monto?: number | null;
  moneda: string;
  estado: string;
  vendedor: string;
  nota?: string | null;
  idVenta?: number | null;
  primeraFilaSeparacion: boolean;
}

export interface ReporteSeparacionPrograma {
  programa: string;
  lotes: number;
  separaciones: number;
  vencidas: number;
  porVencer: number;
  externas: number;
  montoUsd: number;
  montoPen: number;
  filas: ReporteSeparacionFila[];
}

export interface ReporteSeparaciones {
  vendedor: string;
  socioFiltro?: string | null;
  desde: string;
  hasta: string;
  generadoEn: string;
  asociado: boolean;
  incluirAnuladas: boolean;
  resumen: ReporteSeparacionResumen;
  programas: ReporteSeparacionPrograma[];
}

@Injectable({ providedIn: 'root' })
export class ReporteSeparacionesService {

  private readonly URL = `${environment.apiUrl}/api/reportes/separaciones`;

  constructor(private http: HttpClient) { }

  obtener(filtros: ReporteSeparacionFiltros): Observable<ReporteSeparaciones> {
    return this.http.get<ReporteSeparaciones>(this.URL, { params: this.params(filtros) });
  }

  descargarPdf(filtros: ReporteSeparacionFiltros): Observable<Blob> {
    return this.http.get(this.URL + '/pdf', {
      params: this.params(filtros),
      responseType: 'blob'
    });
  }

  private params(filtros: ReporteSeparacionFiltros): HttpParams {
    let params = new HttpParams();
    if (filtros.desde) params = params.set('desde', filtros.desde);
    if (filtros.hasta) params = params.set('hasta', filtros.hasta);
    if (filtros.idProyecto != null) {
      params = params.set('idProyecto', String(filtros.idProyecto));
    }
    if (filtros.idVendedorAsociado != null) {
      params = params.set('idVendedorAsociado', String(filtros.idVendedorAsociado));
    }
    params = params.set('incluirAnuladas', String(!!filtros.incluirAnuladas));
    return params;
  }
}
