import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subject, takeUntil } from 'rxjs';
import { AlertService } from '../../../services/alert.service';
import { Asociado, AsociadoService } from '../../../services/asociado.service';
import { Proyecto, ProyectoService } from '../../../services/proyecto.service';
import { TokenService } from '../../../auth/token.service';
import {
  ReporteFila,
  ReporteFiltros,
  ReportePrograma,
  ReporteResumen,
  ReporteVentas,
  ReporteVentasService
} from '../../../services/reporte-ventas.service';

@Component({
  selector: 'app-mis-ventas',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './mis-ventas.component.html',
  styleUrl: './mis-ventas.component.scss'
})
export class MisVentasComponent implements OnInit, OnDestroy {

  readonly esAsociado: boolean;
  cargando = true;
  descargando = false;
  reporte: ReporteVentas | null = null;

  proyectos: Proyecto[] = [];
  asociados: Asociado[] = [];

  filtros: {
    desde: string;
    hasta: string;
    idProyecto: number | null;
    idVendedorAsociado: number | null;
    incluirAnuladas: boolean;
  };

  private readonly destroy$ = new Subject<void>();

  constructor(
    private reporteService: ReporteVentasService,
    private proyectoService: ProyectoService,
    private asociadoService: AsociadoService,
    private tokenService: TokenService,
    private alert: AlertService
  ) {
    this.esAsociado = this.tokenService.esAsociado();
    this.filtros = {
      desde: this.inicioMes(),
      hasta: this.hoy(),
      idProyecto: null,
      idVendedorAsociado: null,
      incluirAnuladas: false
    };
  }

  ngOnInit(): void {
    this.cargarCatalogos();
    this.cargar();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  cargar(): void {
    this.cargando = true;
    const filtros: ReporteFiltros = {
      desde: this.filtros.desde,
      hasta: this.filtros.hasta,
      idProyecto: this.filtros.idProyecto,
      idVendedorAsociado: this.esAsociado ? null : this.filtros.idVendedorAsociado,
      incluirAnuladas: this.filtros.incluirAnuladas
    };

    this.reporteService.obtener(filtros)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (data) => {
          this.reporte = data;
          this.cargando = false;
        },
        error: (err) => {
          this.cargando = false;
          this.alert.toastError(
            err?.error?.mensaje || 'No se pudo cargar el reporte de ventas');
        }
      });
  }

  descargarPdf(): void {
    if (this.descargando) return;
    this.descargando = true;

    const filtros: ReporteFiltros = {
      desde: this.filtros.desde,
      hasta: this.filtros.hasta,
      idProyecto: this.filtros.idProyecto,
      idVendedorAsociado: this.esAsociado ? null : this.filtros.idVendedorAsociado,
      incluirAnuladas: this.filtros.incluirAnuladas
    };

    this.reporteService.descargarPdf(filtros)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (blob) => {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `mis-ventas-${this.filtros.desde || 'inicio'}-${this.filtros.hasta || 'fin'}.pdf`;
          a.click();
          URL.revokeObjectURL(url);
          this.descargando = false;
        },
        error: () => {
          this.descargando = false;
          this.alert.toastError('No se pudo generar el PDF');
        }
      });
  }

  limpiar(): void {
    this.filtros = {
      desde: this.inicioMes(),
      hasta: this.hoy(),
      idProyecto: null,
      idVendedorAsociado: null,
      incluirAnuladas: false
    };
    this.cargar();
  }

  private cargarCatalogos(): void {
    this.proyectoService.listar()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (data) => this.proyectos = [...data].sort((a, b) =>
          (a.nombre || '').localeCompare(b.nombre || '', 'es', { sensitivity: 'base' })),
        error: () => this.proyectos = []
      });

    if (!this.esAsociado) {
      this.asociadoService.listar()
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: (data) => this.asociados = data.filter(a => a.estado === 'activo'),
          error: () => this.asociados = []
        });
    }
  }

  comisionResumen(r: ReporteResumen): number {
    return this.esAsociado ? Number(r.comisionAsociado ?? 0) : Number(r.comisionTotal ?? 0);
  }

  pagadoResumen(r: ReporteResumen): number {
    return this.esAsociado ? Number(r.comisionAsociadoPagada ?? 0) : Number(r.comisionPagada ?? 0);
  }

  pendienteResumen(r: ReporteResumen): number {
    return this.esAsociado
      ? Number(r.comisionAsociadoPendiente ?? 0)
      : Number(r.comisionPendiente ?? 0);
  }

  comisionPrograma(p: ReportePrograma): number {
    return this.esAsociado ? Number(p.comisionAsociado ?? 0) : Number(p.comisionTotal ?? 0);
  }

  pagadoPrograma(p: ReportePrograma): number {
    return this.esAsociado ? Number(p.comisionAsociadoPagada ?? 0) : Number(p.comisionPagada ?? 0);
  }

  pendientePrograma(p: ReportePrograma): number {
    return this.esAsociado
      ? Number(p.comisionAsociadoPendiente ?? 0)
      : Number(p.comisionPendiente ?? 0);
  }

  comisionFila(f: ReporteFila): number | null {
    if (!f.primeraFilaVenta) return null;
    return this.esAsociado
      ? Number(f.comisionAsociado ?? 0)
      : Number(f.comisionTotal ?? 0);
  }

  pagadoFila(f: ReporteFila): number | null {
    if (!f.primeraFilaVenta) return null;
    return this.esAsociado
      ? Number(f.comisionAsociadoPagada ?? 0)
      : Number(f.comisionPagada ?? 0);
  }

  porcentaje(f: ReporteFila): string {
    if (f.porcentajeComision == null) return '—';
    return `${(Number(f.porcentajeComision) * 100).toFixed(2)}%`;
  }

  dinero(value?: number | null): string {
    if (value == null || !Number.isFinite(Number(value))) return '—';
    return new Intl.NumberFormat('es-PE', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(Number(value));
  }

  fecha(value?: string | null): string {
    if (!value) return '—';
    const d = new Date(value + 'T00:00:00');
    return d.toLocaleDateString('es-PE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    });
  }

  claseEstado(estado?: string | null): string {
    switch ((estado || '').toUpperCase()) {
      case 'ACTIVA': return 'estado-activa';
      case 'PENDIENTE': return 'estado-pendiente';
      case 'ANULADA':
      case 'RECHAZADA': return 'estado-anulada';
      default: return '';
    }
  }

  esVentaAnulada(f: ReporteFila): boolean {
    const e = (f.estado || '').toUpperCase();
    return e === 'ANULADA' || e === 'RECHAZADA';
  }

  hoy(): string {
    const d = new Date();
    return this.iso(d);
  }

  private inicioMes(): string {
    const d = new Date();
    d.setDate(1);
    return this.iso(d);
  }

  private iso(d: Date): string {
    const mes = String(d.getMonth() + 1).padStart(2, '0');
    const dia = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${mes}-${dia}`;
  }
}
