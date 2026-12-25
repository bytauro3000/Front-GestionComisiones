import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export interface ReporteFiltros {
  desde?: string | null;
  hasta?: string | null;
  idProyecto?: number | null;
  idVendedorAsociado?: number | null;
  incluirAnuladas?: boolean;
}

export interface ReporteResumen {
  lotes: number;
  ventas: number;
  precioVenta: number;
  inicial: number;
  comisionTotal: number;
  comisionPagada: number;
  comisionPendiente: number;
  comisionAsociado: number;
  comisionAsociadoPagada: number;
  comisionAsociadoPendiente: number;
}

export interface ReporteFila {
  idVenta: number;
  fechaVenta: string;
  programa: string;
  manzana: string;
  numero: string;
  areaM2?: number | null;
  precioM2?: number | null;
  precio?: number | null;
  inicial?: number | null;
  modalidad: string;
  cliente: string;
  documento: string;
  vendedor: string;
  estado: string;
  porcentajeComision?: number | null;
  comisionTotal?: number | null;
  comisionPagada?: number | null;
  comisionPendiente?: number | null;
  comisionAsociado?: number | null;
  comisionAsociadoPagada?: number | null;
  primeraFilaVenta: boolean;
}

export interface ReportePrograma {
  programa: string;
  lotes: number;
  ventas: number;
  precioVenta: number;
  inicial: number;
  comisionTotal: number;
  comisionPagada: number;
  comisionPendiente: number;
  comisionAsociado: number;
  comisionAsociadoPagada: number;
  comisionAsociadoPendiente: number;
  filas: ReporteFila[];
}

export interface ReporteVentas {
  vendedor: string;
  socioFiltro?: string | null;
  desde?: string | null;
  hasta?: string | null;
  generadoEn: string;
  asociado: boolean;
  incluirAnuladas: boolean;
  resumen: ReporteResumen;
  programas: ReportePrograma[];
}

@Injectable({ providedIn: 'root' })
export class ReporteVentasService {

  private readonly URL = `${environment.apiUrl}/api/reportes/ventas`;

  constructor(private http: HttpClient) { }

  obtener(filtros: ReporteFiltros): Observable<ReporteVentas> {
    return this.http.get<ReporteVentas>(this.URL, { params: this.params(filtros) });
  }

  descargarPdf(filtros: ReporteFiltros): Observable<Blob> {
    return this.http.get(this.URL + '/pdf', {
      params: this.params(filtros),
      responseType: 'blob'
    });
  }

  private params(filtros: ReporteFiltros): HttpParams {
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
