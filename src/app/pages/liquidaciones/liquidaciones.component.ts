import { Component, HostListener, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import Swal from 'sweetalert2';
import {
  LiquidacionItem,
  LiquidacionSocio,
  LiquidacionSocioDetalle,
  LiquidacionSocioService,
  SaldoSocio
} from '../../services/liquidacion-socio.service';
import { CurrencyFormatterDirective } from '../../directives/currency-formatter';
import { AlertService } from '../../services/alert.service';
import { TokenService } from '../../auth/token.service';

interface GrupoLoteLiquidacion {
  key: string;
  manzana: string;
  numero: string;
  montoPendiente: number;
  idsPagos: number[];
}

interface GrupoProyectoLiquidacion {
  key: string;
  programa: string;
  montoPendiente: number;
  lotes: GrupoLoteLiquidacion[];
}

@Component({
  selector: 'app-liquidaciones',
  standalone: true,
  imports: [CommonModule, FormsModule, CurrencyFormatterDirective],
  templateUrl: './liquidaciones.component.html',
  styleUrl: './liquidaciones.component.scss'
})
export class LiquidacionesComponent implements OnInit {

  saldos: SaldoSocio[] = [];
  liquidaciones: LiquidacionSocio[] = [];
  cargando = false;
  cargandoHistorial = false;
  procesandoId: number | null = null;

  modalAbierto = false;
  guardando = false;
  cargandoLotes = false;
  itemsLiquidacion: LiquidacionItem[] = [];
  itemsSeleccionados = new Set<number>();
  private totalPendienteBase = 0;
  private descuentoIgvBase = 0;

  detalleAbierto = false;
  cargandoDetalle = false;
  detalleSocio: LiquidacionSocioDetalle | null = null;

  form = this.formVacio();
  readonly esAsociado: boolean;

  constructor(
    private liquidacionService: LiquidacionSocioService,
    private alert: AlertService,
    tokenService: TokenService
  ) {
    this.esAsociado = tokenService.esAsociado();
  }

  ngOnInit(): void {
    this.cargar();
  }

  @HostListener('window:app:data-changed')
  onRealtimeChange(): void {
    this.cargar();
  }

  cargar(): void {
    this.cargando = true;
    this.liquidacionService.saldos().subscribe({
      next: (data) => {
        this.saldos = data;
        this.cargando = false;
      },
      error: () => {
        this.cargando = false;
        this.alert.toastError('Error al cargar los saldos de socios', 'Error');
      }
    });
    this.cargarHistorial();
  }

  cargarHistorial(): void {
    this.cargandoHistorial = true;
    this.liquidacionService.listar().subscribe({
      next: (data) => {
        this.liquidaciones = data;
        this.cargandoHistorial = false;
      },
      error: () => {
        this.cargandoHistorial = false;
      }
    });
  }

  get neto(): number {
    const bruto = this.form.montoBruto || 0;
    const igv = this.form.descuentoIgv || 0;
    const detraccion = this.form.descuentoDetraccion || 0;
    return Math.round((bruto - igv - detraccion) * 100) / 100;
  }

  get montoSeleccionado(): number {
    const total = this.itemsLiquidacion
      .filter(i => this.itemsSeleccionados.has(i.idPago))
      .reduce((acc, i) => acc + (Number(i.montoPendiente) || 0), 0);
    return Math.round(total * 100) / 100;
  }

  get gruposLiquidacion(): GrupoProyectoLiquidacion[] {
    const proyectos = new Map<string, GrupoProyectoLiquidacion>();
    for (const item of this.itemsLiquidacion) {
      const pendiente = Number(item.montoPendiente) || 0;
      if (pendiente <= 0) continue;

      const programa = (item.programa || '').trim() || 'Sin programa';
      const keyProyecto = programa.toLocaleUpperCase('es');
      let proyecto = proyectos.get(keyProyecto);
      if (!proyecto) {
        proyecto = {
          key: keyProyecto,
          programa,
          montoPendiente: 0,
          lotes: []
        };
        proyectos.set(keyProyecto, proyecto);
      }

      const keyLote = `${item.idComision}:${item.idLote ?? 0}`;
      let lote = proyecto.lotes.find(l => l.key === keyLote);
      if (!lote) {
        lote = {
          key: keyLote,
          manzana: item.manzana || '',
          numero: item.numero || '',
          montoPendiente: 0,
          idsPagos: []
        };
        proyecto.lotes.push(lote);
      }
      lote.montoPendiente = Math.round((lote.montoPendiente + pendiente) * 100) / 100;
      if (!lote.idsPagos.includes(item.idPago)) {
        lote.idsPagos.push(item.idPago);
      }
      proyecto.montoPendiente = Math.round((proyecto.montoPendiente + pendiente) * 100) / 100;
    }

    return [...proyectos.values()]
      .map(p => ({
        ...p,
        lotes: [...p.lotes].sort((a, b) =>
          (a.manzana || '').localeCompare(b.manzana || '', 'es', { numeric: true, sensitivity: 'base' })
          || (a.numero || '').localeCompare(b.numero || '', 'es', { numeric: true, sensitivity: 'base' }))
      }))
      .sort((a, b) =>
        (a.programa || '').localeCompare(b.programa || '', 'es', { sensitivity: 'base' }));
  }

  grupoSeleccionado(g: GrupoLoteLiquidacion): boolean {
    return g.idsPagos.length > 0 && g.idsPagos.every(id => this.itemsSeleccionados.has(id));
  }

  toggleGrupo(g: GrupoLoteLiquidacion, seleccionado: boolean): void {
    for (const id of g.idsPagos) {
      if (seleccionado) {
        this.itemsSeleccionados.add(id);
      } else {
        this.itemsSeleccionados.delete(id);
      }
    }
    this.recalcularDesdeSeleccion();
  }

  seleccionarTodosLotes(): void {
    for (const p of this.gruposLiquidacion) {
      for (const lote of p.lotes) {
        for (const id of lote.idsPagos) {
          this.itemsSeleccionados.add(id);
        }
      }
    }
    this.recalcularDesdeSeleccion();
  }

  limpiarSeleccionLotes(): void {
    this.itemsSeleccionados.clear();
    this.recalcularDesdeSeleccion();
  }

  private recalcularDesdeSeleccion(): void {
    const bruto = this.montoSeleccionado;
    this.form.montoBruto = bruto;
    this.form.descuentoIgv = this.totalPendienteBase > 0
      ? Math.round(this.descuentoIgvBase * (bruto / this.totalPendienteBase) * 100) / 100
      : 0;
    this.form.descuentoDetraccion = Math.round(bruto * 0.10 * 100) / 100;
  }

  abrirLiquidar(s: SaldoSocio): void {
    this.form = {
      idSocio: s.idSocio,
      socioNombre: s.socioNombre,
      fecha: this.hoy(),
      montoBruto: 0,
      descuentoIgv: 0,
      descuentoDetraccion: 0,
      referencia: '',
      notas: ''
    };
    this.itemsLiquidacion = [];
    this.itemsSeleccionados = new Set<number>();
    this.totalPendienteBase = 0;
    this.descuentoIgvBase = 0;
    this.modalAbierto = true;
    this.cargandoLotes = true;
    this.liquidacionService.detalle(s.idSocio).subscribe({
      next: (r) => {
        this.cargandoLotes = false;
        this.itemsLiquidacion = r.items || [];
        this.totalPendienteBase = r.montoPendiente || 0;
        this.descuentoIgvBase = r.descuentoIgv || 0;
        for (const item of this.itemsLiquidacion) {
          if ((item.montoPendiente || 0) > 0) {
            this.itemsSeleccionados.add(item.idPago);
          }
        }
        this.recalcularDesdeSeleccion();
      },
      error: (err) => {
        this.cargandoLotes = false;
        this.alert.toastError(err?.error?.mensaje || 'No se pudieron cargar los lotes cobrados', 'Error');
      }
    });
  }

  cerrarModal(): void {
    this.modalAbierto = false;
    this.itemsLiquidacion = [];
    this.itemsSeleccionados = new Set<number>();
  }

  abrirDetalle(s: SaldoSocio): void {
    this.detalleAbierto = true;
    this.cargandoDetalle = true;
    this.detalleSocio = null;
    this.liquidacionService.detalle(s.idSocio).subscribe({
      next: (r) => {
        this.detalleSocio = r;
        this.cargandoDetalle = false;
      },
      error: (err) => {
        this.cargandoDetalle = false;
        this.detalleAbierto = false;
        this.alert.toastError(err?.error?.mensaje || 'No se pudo cargar el detalle del socio', 'Error');
      }
    });
  }

  cerrarDetalle(): void {
    this.detalleAbierto = false;
    this.detalleSocio = null;
  }

  guardar(): void {
    if (this.guardando) return;
    if (!this.form.idSocio) {
      this.alert.toastWarning('Seleccione un socio');
      return;
    }
    const idsPagos = [...this.itemsSeleccionados];
    const bruto = this.montoSeleccionado;
    if (idsPagos.length === 0 || bruto <= 0) {
      this.alert.toastWarning('Seleccione al menos un lote cobrado para liquidar');
      return;
    }
    this.form.montoBruto = bruto;
    if ((this.form.descuentoIgv || 0) < 0 || (this.form.descuentoDetraccion || 0) < 0) {
      this.alert.toastWarning('Los descuentos no pueden ser negativos');
      return;
    }
    if (this.neto < 0) {
      this.alert.toastWarning('Los descuentos superan el monto bruto');
      return;
    }

    const dto: LiquidacionSocio = {
      idSocio: this.form.idSocio,
      fecha: this.form.fecha,
      montoBruto: bruto,
      descuentoIgv: this.form.descuentoIgv || 0,
      descuentoDetraccion: this.form.descuentoDetraccion || 0,
      referencia: this.form.referencia?.trim() || undefined,
      notas: this.form.notas?.trim() || undefined,
      idsPagos
    };

    this.guardando = true;
    this.liquidacionService.crear(dto).subscribe({
      next: () => {
        this.guardando = false;
        this.cerrarModal();
        this.alert.success('Liquidación registrada');
        this.cargar();
      },
      error: (err) => {
        this.guardando = false;
        this.alert.toastError(err?.error?.mensaje || 'No se pudo registrar la liquidación', 'Error');
      }
    });
  }

  eliminar(l: LiquidacionSocio): void {
    Swal.fire({
      title: 'Eliminar liquidación',
      html: `¿Eliminar la liquidación de <strong>${l.socioNombre || 'socio'}</strong> por <strong>${this.moneda(l.montoNeto || 0)}</strong>?`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, eliminar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#ef4444'
    }).then((result) => {
      if (!result.isConfirmed) return;
      this.procesandoId = l.id ?? null;
      this.liquidacionService.eliminar(l.id!).subscribe({
        next: () => {
          this.procesandoId = null;
          this.alert.success('Liquidación eliminada');
          this.cargar();
        },
        error: (err) => {
          this.procesandoId = null;
          this.alert.toastError(err?.error?.mensaje || 'No se pudo eliminar', 'Error');
        }
      });
    });
  }

  etiquetaTipoPago(item: LiquidacionItem): string {
    switch (item.tipoPago) {
      case 'ANTICIPO':
        return 'Anticipo';
      case 'TOTAL':
        return 'Total';
      case 'AJUSTE':
        return 'Ajuste';
      case 'CUOTA':
        return item.numeroCuota != null ? `Cuota #${item.numeroCuota}` : 'Cuota';
      default:
        return item.tipoPago || '—';
    }
  }

  moneda(v: number): string {
    return '$ ' + new Intl.NumberFormat('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(v || 0);
  }

  hoy(): string {
    const d = new Date();
    const mes = String(d.getMonth() + 1).padStart(2, '0');
    const dia = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${mes}-${dia}`;
  }

  private formVacio() {
    return {
      idSocio: 0,
      socioNombre: '',
      fecha: this.hoy(),
      montoBruto: 0,
      descuentoIgv: 0,
      descuentoDetraccion: 0,
      referencia: '',
      notas: ''
    };
  }
}
