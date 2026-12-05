import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subject, takeUntil } from 'rxjs';
import { AlertService } from '../../../services/alert.service';
import { Asociado, AsociadoService } from '../../../services/asociado.service';
import { Proyecto, ProyectoService } from '../../../services/proyecto.service';
import { TokenService } from '../../../auth/token.service';
import {
  ReporteSeparacionFila,
  ReporteSeparacionFiltros,
  ReporteSeparacionPrograma,
  ReporteSeparacionResumen,
  ReporteSeparaciones,
  ReporteSeparacionesService
} from '../../../services/reporte-separaciones.service';

@Component({
  selector: 'app-mis-separaciones',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './mis-separaciones.component.html',
  styleUrl: './mis-separaciones.component.scss'
})
export class MisSeparacionesComponent implements OnInit, OnDestroy {

  readonly esAsociado: boolean;
  cargando = true;
  descargando = false;
  reporte: ReporteSeparaciones | null = null;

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
    private reporteService: ReporteSeparacionesService,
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
    const filtros: ReporteSeparacionFiltros = {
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
            err?.error?.mensaje || 'No se pudo cargar el reporte de separaciones');
        }
      });
  }

  descargarPdf(): void {
    if (this.descargando) return;
    this.descargando = true;
    const filtros: ReporteSeparacionFiltros = {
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
          a.download = `mis-separaciones-${this.filtros.desde || 'inicio'}-${this.filtros.hasta || 'fin'}.pdf`;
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

  diasTexto(dias?: number | null): string {
    if (dias == null) return '—';
    if (dias < 0) return `Vencida hace ${Math.abs(dias)} d`;
    if (dias === 0) return 'Vence hoy';
    return `${dias} día(s)`;
  }

  diasClase(dias?: number | null): string {
    if (dias == null) return '';
    if (dias < 0) return 'dias-vencida';
    if (dias <= 3) return 'dias-por-vencer';
    return 'dias-ok';
  }

  monto(r: ReporteSeparacionResumen, moneda: 'USD' | 'PEN'): number {
    return Number(moneda === 'PEN' ? r.montoPen : r.montoUsd);
  }

  montoPrograma(p: ReporteSeparacionPrograma, moneda: 'USD' | 'PEN'): number {
    return Number(moneda === 'PEN' ? p.montoPen : p.montoUsd);
  }

  montoFila(f: ReporteSeparacionFila): string {
    if (!f.primeraFilaSeparacion) return '—';
    return this.dinero(f.monto, f.moneda);
  }

  dinero(value?: number | null, moneda?: string | null): string {
    if (value == null || !Number.isFinite(Number(value))) return '—';
    return new Intl.NumberFormat('es-PE', {
      style: 'currency',
      currency: moneda === 'PEN' ? 'PEN' : 'USD',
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
      case 'RESERVADA': return 'estado-reservada';
      case 'CONVERTIDA': return 'estado-convertida';
      case 'ANULADA': return 'estado-anulada';
      default: return '';
    }
  }

  hoy(): string {
    return this.iso(new Date());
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
