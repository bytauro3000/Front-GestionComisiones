import { Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { CurrencyFormatterDirective } from '../../directives/currency-formatter';
import { FormsModule } from '@angular/forms';
import { forkJoin } from 'rxjs';
import Swal from 'sweetalert2';
import {
  ComprobanteService,
  ComprobanteListado,
  PagoDisponible,
  ComprobanteCrear,
  NotaCreditoListado,
  NotaCreditoCrear
} from '../../services/comprobante.service';
import { IntegracionSunatService, IntegracionSunat } from '../../services/integracion-sunat.service';
import { TipoCambioService, TipoCambioVenta } from '../../services/tipo-cambio.service';
import { ComisionService } from '../../services/comision.service';
import { AlertService } from '../../services/alert.service';

interface EmpresaConPagos {
  idEmpresa: number;
  empresaNombre: string;
  total: number;
}

function fechaHoyLima(): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const valor = (tipo: string) => partes.find(p => p.type === tipo)?.value ?? '';
  return `${valor('year')}-${valor('month')}-${valor('day')}`;
}

@Component({
  selector: 'app-comprobantes',
  standalone: true,
  imports: [CommonModule, FormsModule, CurrencyFormatterDirective],
  templateUrl: './comprobantes.component.html',
  styleUrl: './comprobantes.component.scss'
})
export class ComprobantesComponent implements OnInit, OnDestroy {

  comprobantes: ComprobanteListado[] = [];
  notasCredito: NotaCreditoListado[] = [];
  private syncTimer: ReturnType<typeof setInterval> | null = null;
  private readonly syncEnCurso = new Set<number>();
  private readonly ncSyncEnCurso = new Set<number>();
  private readonly ncXmlAutoDescargadas = new Set<number>();
  pagosDisponibles: PagoDisponible[] = [];
  marcandoExterno = new Set<number>();
  cargando = false;

  // ── Nota de crédito ───────────────────────────────────────────────────────
  readonly motivosNc = [
    { codigo: '01', descripcion: 'Anulación de la operación' },
    { codigo: '02', descripcion: 'Anulación por error en el RUC' },
    { codigo: '03', descripcion: 'Corrección por error en la descripción' },
    { codigo: '04', descripcion: 'Descuento global' },
    { codigo: '05', descripcion: 'Descuento por ítem' },
    { codigo: '06', descripcion: 'Devolución total/parcial' },
    { codigo: '07', descripcion: 'Bonificación' },
    { codigo: '08', descripcion: 'Disminución en el valor' },
    { codigo: '09', descripcion: 'Otros' }
  ];
  notaCreditoAbierta = false;
  ncFactura: ComprobanteListado | null = null;
  ncForm: NotaCreditoCrear = { codMotivo: '01', desMotivo: 'Anulación por error en la emisión' };
  emitiendoNc = false;

  // ── Emitir ────────────────────────────────────────────────────────────────
  emitirAbierto = false;
  emitiendo = false;
  consultandoPagos = false;
  readonly hoy = fechaHoyLima();
  fechaEmision = this.hoy;
  conceptoExtra = '';
  idEmpresaSeleccionada: number | null = null;
  pagoIds: number[] = [];

  // ── Detalle ───────────────────────────────────────────────────────────────
  detalle: ComprobanteListado | null = null;

  // ── Integración SUNAT ─────────────────────────────────────────────────────
  integAbierto = false;
  integ: IntegracionSunat | null = null;
  integOriginal: IntegracionSunat | null = null;
  guardandoInteg = false;
  probando = false;
  tcVenta: number | null = null;
  tcVentaFecha = '';
  tcVentaFuente = '';
  tcVentaInfo: TipoCambioVenta | null = null;
  tcVentaError = '';
  permitirTcDesactualizado = false;
  tcVentaManual: number | null = null;

  constructor(
    private comprobanteService: ComprobanteService,
    private integracionService: IntegracionSunatService,
    private tipoCambioService: TipoCambioService,
    private comisionService: ComisionService,
    private alert: AlertService
  ) {}

  ngOnInit(): void {
    this.cargar();
  }

  ngOnDestroy(): void {
    this.detenerPolling();
  }

  @HostListener('window:app:data-changed')
  onRealtimeChange(): void {
    this.cargar();
  }

  cargar(): void {
    this.cargando = true;
    forkJoin({
      comprobantes: this.comprobanteService.listar(),
      notas: this.comprobanteService.listarNotasCredito()
    }).subscribe({
      next: ({ comprobantes, notas }) => {
        this.comprobantes = this.ordenarComprobantes(comprobantes);
        this.notasCredito = notas;
        if (this.detalle) {
          this.detalle = this.comprobantes.find(c => c.id === this.detalle!.id) ?? this.detalle;
        }
        this.cargando = false;
        this.actualizarPolling();
      },
      error: () => {
        this.cargando = false;
        this.alert.toastError('Error al cargar los comprobantes', 'Error');
      }
    });
  }

  get hoyLimaDisplay(): string {
    const [anio, mes, dia] = this.hoy.split('-');
    return `${dia}/${mes}/${anio}`;
  }

  get empresasConPagos(): EmpresaConPagos[] {
    const mapa = new Map<number, EmpresaConPagos>();
    for (const p of this.pagosDisponibles) {
      const actual = mapa.get(p.idEmpresa);
      if (actual) {
        actual.total += p.monto;
      } else {
        mapa.set(p.idEmpresa, {
          idEmpresa: p.idEmpresa,
          empresaNombre: p.empresaNombre,
          total: p.monto
        });
      }
    }
    return Array.from(mapa.values());
  }

  get pagosDeEmpresa(): PagoDisponible[] {
    if (this.idEmpresaSeleccionada == null) return [];
    return this.pagosDisponibles.filter(p => p.idEmpresa === this.idEmpresaSeleccionada);
  }

  private get sumaSeleccionada(): number {
    return this.pagosDeEmpresa
      .filter(p => this.pagoIds.includes(p.idPago))
      .reduce((acc, p) => acc + p.monto, 0);
  }

  /** El monto de las comisiones ya incluye IGV: el total es la suma. */
  get totalSeleccionado(): number {
    return Math.round(this.sumaSeleccionada * 100) / 100;
  }

  get subtotalSeleccionado(): number {
    return Math.round((this.totalSeleccionado / 1.18) * 100) / 100;
  }

  get igvSeleccionado(): number {
    return Math.round((this.totalSeleccionado - this.subtotalSeleccionado) * 100) / 100;
  }

  get tcVentaEfectivo(): number | null {
    if (this.permitirTcDesactualizado && this.tcVentaManual != null && this.tcVentaManual > 0) {
      return this.tcVentaManual;
    }
    return this.tcVenta;
  }

  /** Vista previa de detracción (misma regla que el backend, en soles). */
  get aplicaDetraccionSeleccionada(): boolean {
    const umbral = this.integ?.umbralDetraccion ?? 0;
    const tc = this.tcVentaEfectivo;
    if (!this.integ?.aplicarDetraccion || tc == null) return false;
    const totalPen = Math.round(this.totalSeleccionado * tc * 100) / 100;
    return totalPen > umbral;
  }

  get montoDetraccionSeleccionado(): number {
    const tc = this.tcVentaEfectivo;
    if (!this.aplicaDetraccionSeleccionada || tc == null) return 0;
    const pct = this.integ?.porcentajeDetraccion ?? 0;
    const totalPen = Math.round(this.totalSeleccionado * tc * 100) / 100;
    // Monto en soles redondeado sin decimales (ej: S/ 157).
    return Math.round(totalPen * pct / 100);
  }

  get montoDetraccionDetalle(): number {
    if (!this.detalle) return 0;
    return this.detalle.montoDetraccionPen ?? this.detalle.montoDetraccion ?? 0;
  }

  get requiereConfirmarTc(): boolean {
    return !!this.integ?.aplicarDetraccion
      && !!this.tcVentaInfo?.requiereConfirmacion;
  }

  formatearFecha(iso?: string): string {
    if (!iso) return '';
    const [anio, mes, dia] = iso.split('-');
    return dia && mes && anio ? `${dia}/${mes}/${anio}` : iso;
  }

  // ── Emitir ─────────────────────────────────────────────────────────────────

  abrirEmitir(): void {
    this.pagoIds = [];
    this.conceptoExtra = '';
    this.fechaEmision = this.hoy;
    this.permitirTcDesactualizado = false;
    this.tcVentaManual = null;
    this.idEmpresaSeleccionada = null;
    this.emitirAbierto = true;
    this.cargarConfigDetraccion();
    this.cargarTipoCambioVenta();
    this.consultandoPagos = true;
    this.comprobanteService.pagosDisponibles().subscribe({
      next: (pagos) => {
        this.consultandoPagos = false;
        this.pagosDisponibles = pagos;
        const empresas = this.empresasConPagos;
        if (empresas.length === 1) {
          this.idEmpresaSeleccionada = empresas[0].idEmpresa;
        }
        if (empresas.length === 0) {
          this.alert.toastInfo('No hay pagos cobrados sin facturar');
        }
      },
      error: (err) => {
        this.consultandoPagos = false;
        this.alert.toastError(err?.error?.mensaje || 'No se pudieron cargar los pagos disponibles', 'Error');
      }
    });
  }

  cerrarEmitir(): void {
    this.emitirAbierto = false;
  }

  onFechaEmisionChange(): void {
    this.permitirTcDesactualizado = false;
    this.tcVentaManual = null;
    this.cargarTipoCambioVenta();
  }

  seleccionarEmpresa(idEmpresa: number): void {
    if (this.idEmpresaSeleccionada === idEmpresa) return;
    this.idEmpresaSeleccionada = idEmpresa;
    this.pagoIds = [];
  }

  togglePago(idPago: number): void {
    if (this.pagoIds.includes(idPago)) {
      this.pagoIds = this.pagoIds.filter(x => x !== idPago);
    } else {
      this.pagoIds = [...this.pagoIds, idPago];
    }
  }

  marcarPagoFacturadoExterno(p: PagoDisponible): void {
    if (this.marcandoExterno.has(p.idPago)) return;
    const tipo = p.tipo === 'ANTICIPO' ? 'Anticipo'
      : (p.tipo === 'CUOTA' ? 'Cuota #' + p.numeroCuota : 'Total');
    Swal.fire({
      title: '¿Ya fue facturado en SOL?',
      html: `El pago de <strong>${tipo}</strong> por <strong>$ ${p.monto.toFixed(2)}</strong>
             se excluirá de los pagos disponibles para facturar.<br><br>
             <small>No se emitirá ninguna factura. Podrás restaurarlo desde <strong>Comisiones → detalle → Quitar</strong>.</small>`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, marcar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#d97706'
    }).then((result) => {
      if (result.isConfirmed) {
        this.aplicarMarcarFacturadoExterno(p);
      }
    });
  }

  private aplicarMarcarFacturadoExterno(p: PagoDisponible): void {
    if (this.marcandoExterno.has(p.idPago)) return;
    this.marcandoExterno.add(p.idPago);
    this.comisionService.marcarFacturadoExterno(p.idComision, p.idPago, true).subscribe({
      next: () => {
        this.marcandoExterno.delete(p.idPago);
        this.pagosDisponibles = this.pagosDisponibles.filter(x => x.idPago !== p.idPago);
        this.pagoIds = this.pagoIds.filter(id => id !== p.idPago);
        if (this.idEmpresaSeleccionada != null
            && !this.pagosDisponibles.some(x => x.idEmpresa === this.idEmpresaSeleccionada)) {
          this.idEmpresaSeleccionada = null;
        }
        this.alert.toastSuccess(
          'Pago marcado como ya facturado en SOL; ya no aparecerá para facturar',
          'Pago excluido');
      },
      error: (err) => {
        this.marcandoExterno.delete(p.idPago);
        this.alert.toastError(err?.error?.mensaje || 'No se pudo marcar el pago', 'Error');
      }
    });
  }

  emitir(): void {
    if (this.emitiendo) return;
    if (this.idEmpresaSeleccionada == null) {
      this.alert.toastWarning('Seleccione la empresa a la que se factura');
      return;
    }
    if (this.pagoIds.length === 0) {
      this.alert.toastWarning('Seleccione al menos un pago cobrado');
      return;
    }
    if (!this.fechaEmision) {
      this.alert.toastWarning('Indique la fecha de emisión');
      return;
    }
    if (this.integ?.aplicarDetraccion) {
      if (!this.tcVentaInfo) {
        this.alert.toastWarning(
          this.tcVentaError || 'No se pudo consultar el tipo de cambio venta SBS. Reintente.');
        return;
      }
      if (this.tcVentaInfo.requiereConfirmacion && !this.permitirTcDesactualizado) {
        this.alert.toastWarning(
          `El BCRP aún no publica el TC venta del ${this.formatearFecha(this.tcVentaInfo.fechaEsperada)}. ` +
          'Verifíquelo en SBS/SUNAT o confirme usar el último TC disponible.');
        return;
      }
      if (this.tcVentaInfo.requiereConfirmacion && this.permitirTcDesactualizado
          && (this.tcVentaManual == null || this.tcVentaManual <= 0)) {
        this.alert.toastWarning('Ingrese el tipo de cambio venta SBS verificado (mayor a 0).');
        return;
      }
    }

    const dto: ComprobanteCrear = {
      tipo: 'FACTURA',
      idEmpresa: this.idEmpresaSeleccionada,
      pagos: [...this.pagoIds],
      fechaEmision: this.fechaEmision,
      concepto: this.conceptoExtra.trim() || undefined,
      usarTipoCambioUltimo: undefined,
      tipoCambioVentaManual: this.tcVentaInfo?.requiereConfirmacion
        && this.permitirTcDesactualizado
        ? this.tcVentaManual ?? undefined
        : undefined
    };

    this.emitiendo = true;
    this.comprobanteService.emitir(dto).subscribe({
      next: (comprobante) => {
        this.emitiendo = false;
        this.emitirAbierto = false;
        const numero = comprobante.serie && comprobante.correlativo
          ? `${comprobante.serie}-${comprobante.correlativo}`
          : `#${comprobante.id}`;
        if (comprobante.estado === 'RECHAZADO') {
          this.alert.toastError(
            `Factura ${numero} rechazada: ${comprobante.sunatDescripcion || 'SUNAT rechazó el comprobante'}`,
            'Factura rechazada', { timeOut: 8000 });
        } else if (comprobante.estado === 'ACEPTADO') {
          this.alert.success(`Factura ${numero} aceptada por SUNAT`, 'Factura aceptada');
        } else {
          this.alert.toastInfo(
            `Factura ${numero} enviada. Verificando estado con SUNAT...`,
            'En proceso');
        }
        this.cargar();
      },
      error: (err) => {
        this.emitiendo = false;
        this.alert.toastError(err?.error?.mensaje || 'No se pudo emitir la factura', 'Error de emisión', { timeOut: 6000 });
      }
    });
  }

  // ── Detalle / sincronizar / PDF ───────────────────────────────────────────

  abrirDetalle(c: ComprobanteListado): void {
    this.detalle = c;
  }

  sincronizar(c: ComprobanteListado): void {
    this.sincronizarInterno(c, false);
  }

  private sincronizarInterno(c: ComprobanteListado, silencioso: boolean): void {
    if (this.syncEnCurso.has(c.id)) return;
    this.syncEnCurso.add(c.id);
    this.comprobanteService.sincronizar(c.id).subscribe({
      next: (actualizado) => {
        this.syncEnCurso.delete(c.id);
        const idx = this.comprobantes.findIndex(x => x.id === c.id);
        const anterior = idx >= 0 ? this.comprobantes[idx].estado : c.estado;
        if (idx >= 0) this.comprobantes[idx] = actualizado;
        if (this.detalle?.id === actualizado.id) this.detalle = actualizado;

        const numero = actualizado.serie && actualizado.correlativo
          ? `${actualizado.serie}-${actualizado.correlativo}`
          : `#${actualizado.id}`;

        if (silencioso) {
          if (anterior !== actualizado.estado && actualizado.estado === 'RECHAZADO') {
            this.alert.toastError(
              `Factura ${numero} rechazada: ${actualizado.sunatDescripcion || 'SUNAT rechazó el comprobante'}`,
              'Factura rechazada', { timeOut: 8000 });
          } else if (anterior !== actualizado.estado && actualizado.estado === 'ACEPTADO') {
            this.alert.success(`Factura ${numero} aceptada por SUNAT`, 'Factura aceptada');
          }
        } else if (actualizado.estado === 'RECHAZADO') {
          this.alert.toastError(
            `Factura ${numero} rechazada: ${actualizado.sunatDescripcion || 'SUNAT rechazó el comprobante'}`,
            'Factura rechazada', { timeOut: 8000 });
        } else {
          this.alert.success(`Estado: ${this.etiquetaEstado(actualizado.estado)}`, 'Sincronizado con SUNAT');
        }
        this.actualizarPolling();
      },
      error: (err) => {
        this.syncEnCurso.delete(c.id);
        if (!silencioso) {
          this.alert.toastError(err?.error?.mensaje || 'No se pudo sincronizar con SUNAT', 'Error');
        }
      }
    });
  }

  private actualizarPolling(): void {
    const hayPendientes = this.comprobantes.some(
      c => c.estado === 'EN_PROCESO' || c.estado === 'EMITIDO')
      || this.notasCredito.some(n => n.estado === 'EN_PROCESO');
    if (!hayPendientes) {
      this.detenerPolling();
      return;
    }
    if (this.syncTimer) return;
    this.syncTimer = setInterval(() => {
      for (const c of this.comprobantes.filter(
        x => x.estado === 'EN_PROCESO' || x.estado === 'EMITIDO')) {
        this.sincronizarInterno(c, true);
      }
      for (const n of this.notasCredito.filter(x => x.estado === 'EN_PROCESO')) {
        this.sincronizarNotaCredito(n, true);
      }
    }, 5000);
  }

  // ── Notas de crédito ──────────────────────────────────────────────────────

  notasDe(idComprobante: number): NotaCreditoListado[] {
    return this.notasCredito.filter(n => n.idComprobanteAfectado === idComprobante);
  }

  puedeEmitirNota(c: ComprobanteListado): boolean {
    return c.estado === 'ACEPTADO' && !this.notasCredito.some(
      n => n.idComprobanteAfectado === c.id
        && (n.estado === 'EN_PROCESO' || n.estado === 'ACEPTADO'));
  }

  abrirNotaCredito(c: ComprobanteListado): void {
    if (!this.puedeEmitirNota(c)) return;
    this.ncFactura = c;
    this.ncForm = { codMotivo: '01', desMotivo: 'Anulación por error en la emisión' };
    this.notaCreditoAbierta = true;
  }

  cerrarNotaCredito(): void {
    if (this.emitiendoNc) return;
    this.notaCreditoAbierta = false;
    this.ncFactura = null;
  }

  onMotivoNcChange(): void {
    const motivo = this.motivosNc.find(m => m.codigo === this.ncForm.codMotivo);
    if (motivo) {
      this.ncForm.desMotivo = motivo.descripcion;
    }
  }

  emitirNotaCredito(): void {
    if (!this.ncFactura || this.emitiendoNc) return;
    if (!this.ncForm.desMotivo || !this.ncForm.desMotivo.trim()) {
      this.alert.toastWarning('Indique la descripción del motivo');
      return;
    }
    const factura = this.ncFactura;
    const dto: NotaCreditoCrear = {
      codMotivo: this.ncForm.codMotivo || '01',
      desMotivo: this.ncForm.desMotivo.trim()
    };
    this.emitiendoNc = true;
    this.comprobanteService.emitirNotaCredito(factura.id, dto).subscribe({
      next: (nc) => {
        this.emitiendoNc = false;
        this.notaCreditoAbierta = false;
        this.ncFactura = null;
        const numero = nc.serie && nc.correlativo
          ? `${nc.serie}-${nc.correlativo}` : `#${nc.id}`;
        if (nc.estado === 'RECHAZADO') {
          this.alert.toastError(
            `Nota de crédito ${numero} rechazada: ${nc.sunatDescripcion || 'SUNAT rechazó la nota de crédito'}`,
            'Nota de crédito rechazada', { timeOut: 8000 });
        } else if (nc.estado === 'ACEPTADO') {
          this.alert.success(`Nota de crédito ${numero} aceptada; factura anulada`, 'Nota de crédito aceptada');
          this.autoDescargarXmlNotaCredito(nc);
        } else {
          this.alert.toastInfo(
            `Nota de crédito ${numero} enviada. Verificando estado con SUNAT...`,
            'En proceso');
        }
        this.cargar();
      },
      error: (err) => {
        this.emitiendoNc = false;
        this.alert.toastError(
          err?.error?.mensaje || 'No se pudo emitir la nota de crédito',
          'Error de emisión', { timeOut: 7000 });
      }
    });
  }

  sincronizarNotaCredito(n: NotaCreditoListado, silencioso = false): void {
    if (this.ncSyncEnCurso.has(n.id)) return;
    this.ncSyncEnCurso.add(n.id);
    this.comprobanteService.sincronizarNotaCredito(n.id).subscribe({
      next: (actualizada) => {
        this.ncSyncEnCurso.delete(n.id);
        const idx = this.notasCredito.findIndex(x => x.id === n.id);
        const anterior = idx >= 0 ? this.notasCredito[idx].estado : n.estado;
        if (idx >= 0) this.notasCredito[idx] = actualizada;
        const numero = actualizada.serie && actualizada.correlativo
          ? `${actualizada.serie}-${actualizada.correlativo}` : `#${actualizada.id}`;

        if (actualizada.estado === 'ACEPTADO') {
          const factura = this.comprobantes.find(c => c.id === actualizada.idComprobanteAfectado);
          if (factura) {
            factura.estado = 'ANULADO';
            if (this.detalle?.id === factura.id) {
              this.detalle = { ...factura };
            }
          }
          if (anterior !== 'ACEPTADO') {
            this.autoDescargarXmlNotaCredito(actualizada);
          }
          if (!silencioso || anterior !== 'ACEPTADO') {
            this.alert.success(
              `Nota de crédito ${numero} aceptada; factura anulada`,
              'Nota de crédito aceptada');
          }
        } else if (actualizada.estado === 'RECHAZADO') {
          if (!silencioso || anterior !== 'RECHAZADO') {
            this.alert.toastError(
              `Nota de crédito ${numero} rechazada: ${actualizada.sunatDescripcion || 'SUNAT rechazó la nota de crédito'}`,
              'Nota de crédito rechazada', { timeOut: 8000 });
          }
        } else if (!silencioso) {
          this.alert.success(
            `Estado: ${this.etiquetaEstado(actualizada.estado)}`,
            'Sincronizado con SUNAT');
        }
        this.actualizarPolling();
      },
      error: (err) => {
        this.ncSyncEnCurso.delete(n.id);
        if (!silencioso) {
          this.alert.toastError(
            err?.error?.mensaje || 'No se pudo sincronizar la nota de crédito',
            'Error');
        }
      }
    });
  }

  descargarPdfNotaCredito(n: NotaCreditoListado): void {
    this.comprobanteService.descargarPdfNotaCredito(n.id).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const nombre = `${n.serie || 'FC01'}-${n.correlativo || n.id}.pdf`;
        const a = document.createElement('a');
        a.href = url;
        a.download = nombre;
        a.click();
        URL.revokeObjectURL(url);
        this.alert.toastSuccess('PDF de nota de crédito descargado: ' + nombre);
      },
      error: (err) => {
        this.alert.toastError(
          err?.error?.mensaje || 'No se pudo descargar el PDF de la nota de crédito',
          'Error');
      }
    });
  }

  descargarXmlNotaCredito(n: NotaCreditoListado, silencioso = false): void {
    this.comprobanteService.descargarXmlNotaCredito(n.id).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const nombre = this.nombreXmlNotaCredito(n);
        const a = document.createElement('a');
        a.href = url;
        a.download = nombre;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        if (!silencioso) {
          this.alert.toastSuccess('XML de nota de crédito descargado: ' + nombre);
        }
      },
      error: () => {
        if (!silencioso) {
          this.alert.toastError('No se pudo descargar el XML de la nota de crédito', 'Error');
        }
      }
    });
  }

  private autoDescargarXmlNotaCredito(n: NotaCreditoListado): void {
    if (this.ncXmlAutoDescargadas.has(n.id)) return;
    this.ncXmlAutoDescargadas.add(n.id);
    this.descargarXmlNotaCredito(n, true);
  }

  private nombreXmlNotaCredito(n: NotaCreditoListado): string {
    const correlativo = String(n.correlativo ?? n.id).padStart(6, '0');
    return `${n.serie || 'FC01'}-${correlativo}.xml`;
  }

  private detenerPolling(): void {
    if (this.syncTimer) {
      clearInterval(this.syncTimer);
      this.syncTimer = null;
    }
  }

  descargarPdf(c: ComprobanteListado): void {
    this.comprobanteService.descargarPdf(c.id).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const nombre = `${c.serie || 'F'}-${c.correlativo || c.id}.pdf`;
        const a = document.createElement('a');
        a.href = url;
        a.download = nombre;
        a.click();
        URL.revokeObjectURL(url);
        this.alert.toastSuccess('PDF descargado: ' + nombre);
      },
      error: (err) => {
        this.alert.toastError(err?.error?.mensaje || 'No se pudo descargar el PDF', 'Error');
      }
    });
  }

  private cargarConfigDetraccion(): void {
    if (!this.integ) {
      this.integracionService.obtener().subscribe({
        next: (config) => { this.integ = config; },
        error: () => { /* sin configuración no se previsualiza la detracción */ }
      });
    }
  }

  private cargarTipoCambioVenta(): void {
    if (!this.fechaEmision) {
      this.tcVentaInfo = null;
      this.tcVenta = null;
      return;
    }
    this.tcVentaError = '';
    this.tipoCambioService.obtenerVenta(this.fechaEmision).subscribe({
      next: (info) => {
        this.tcVentaInfo = info;
        this.tcVenta = info.venta;
        this.tcVentaFecha = info.fechaVenta;
        this.tcVentaFuente = info.fuente;
        this.permitirTcDesactualizado = false;
        this.tcVentaManual = null;
      },
      error: (err) => {
        this.tcVentaInfo = null;
        this.tcVenta = null;
        this.tcVentaFecha = '';
        this.tcVentaFuente = '';
        this.permitirTcDesactualizado = false;
        this.tcVentaManual = null;
        this.tcVentaError = err?.error?.mensaje || 'No se pudo consultar el tipo de cambio venta SBS.';
      }
    });
  }

  // ── Integración SUNAT ─────────────────────────────────────────────────────

  abrirIntegracion(): void {
    this.integAbierto = true;
    this.integ = null;
    this.integracionService.obtener().subscribe({
      next: (config) => {
        this.integ = { ...config };
        this.integOriginal = { ...config };
      },
      error: (err) => {
        this.alert.toastError(err?.error?.mensaje || 'No se pudo cargar la configuración', 'Error');
        this.integAbierto = false;
      }
    });
  }

  cerrarIntegracion(): void {
    this.integAbierto = false;
    this.integ = null;
    this.integOriginal = null;
  }

  async guardarIntegracion(): Promise<void> {
    if (!this.integ || this.guardandoInteg) return;
    if (!this.integ.serieFactura || !/^F\d{3}|\d{4}$/.test(this.integ.serieFactura)) {
      this.alert.toastWarning('La serie debe empezar con F (ej: F001)');
      return;
    }
    if (this.integ.aplicarDetraccion && !this.integ.ctaBanco?.trim()) {
      this.alert.toastWarning('Indique la cuenta bancaria para la detracción o desactívela');
      return;
    }

    const ok = await this.alert.confirmarEdicion('¿Guardar los cambios de la configuración de facturación?');
    if (!ok) return;

    this.guardandoInteg = true;
    this.integracionService.guardar(this.integ).subscribe({
      next: (guardado) => {
        this.guardandoInteg = false;
        this.integ = { ...guardado };
        this.integOriginal = { ...guardado };
        this.alert.success('Configuración de facturación guardada');
        this.cerrarIntegracion();
      },
      error: (err) => {
        this.guardandoInteg = false;
        this.alert.toastError(err?.error?.mensaje || 'No se pudo guardar la configuración', 'Error');
      }
    });
  }

  probarConexion(): void {
    if (!this.integ || this.probando) return;
    const integ = this.integ;
    const hayCredencialesNuevas = !!(integ.apiKey?.trim() || integ.apiSecret?.trim());
    const faltanCredenciales = !integ.apiKeyConfigurado || !integ.apiSecretConfigurado;
    const cambioUrlOSerie = integ.apiUrl !== this.integOriginal?.apiUrl
      || integ.serieFactura !== this.integOriginal?.serieFactura;

    if (!hayCredencialesNuevas && !faltanCredenciales && !cambioUrlOSerie) {
      // Reabrir el modal deja los campos vacíos a propósito: el backend ya
      // conserva el secret y debe probarse directamente sin reenviarlo vacío.
      this.ejecutarPrueba();
      return;
    }

    this.probando = true;
    this.integracionService.guardar(integ).subscribe({
      next: (guardado) => {
        this.integ = {
          ...guardado,
          apiKey: integ.apiKey,
          apiSecret: integ.apiSecret
        };
        this.ejecutarPrueba();
      },
      error: (err) => {
        this.probando = false;
        this.alert.toastError(err?.error?.mensaje || 'No se pudo guardar la configuración', 'Error');
      }
    });
  }

  private ejecutarPrueba(): void {
    this.probando = true;
    this.integracionService.probar().subscribe({
      next: (res) => {
        this.probando = false;
        if (res.conectado) {
          this.alert.success('Conexión exitosa con api-sunat', 'Conectado');
        } else {
          this.alert.toastError(
            res.mensaje || 'api-sunat rechazó las credenciales o no responde',
            'Sin conexión');
        }
      },
      error: (err) => {
        this.probando = false;
        this.alert.toastError(err?.error?.mensaje || 'No se pudo probar la conexión', 'Error');
      }
    });
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  etiquetaEstado(estado: string): string {
    switch (estado) {
      case 'EMITIDO': return 'Emitido';
      case 'EN_PROCESO': return 'En proceso';
      case 'ACEPTADO': return 'Aceptado';
      case 'RECHAZADO': return 'Rechazado';
      case 'ANULADO': return 'Anulado';
      default: return estado;
    }
  }

  claseEstado(estado: string): string {
    switch (estado) {
      case 'ACEPTADO': return 'badge-activo';
      case 'RECHAZADO': return 'badge-inactivo';
      case 'ANULADO': return 'badge-inactivo';
      case 'EN_PROCESO': return 'badge-warning';
      default: return 'badge-info';
    }
  }

  formatoNumero(valor: string | undefined): string {
    if (!valor) return '';
    return valor;
  }

  /** Ordena las facturas por serie y correlativo (más reciente primero). */
  private ordenarComprobantes(lista: ComprobanteListado[]): ComprobanteListado[] {
    return [...lista].sort((a, b) => {
      const serieA = (a.serie || '').trim().toUpperCase();
      const serieB = (b.serie || '').trim().toUpperCase();
      if (serieA !== serieB) return serieA.localeCompare(serieB);
      const numA = parseInt(String(a.correlativo ?? ''), 10);
      const numB = parseInt(String(b.correlativo ?? ''), 10);
      if (!Number.isNaN(numA) && !Number.isNaN(numB) && numA !== numB) {
        return numB - numA;
      }
      return String(b.correlativo ?? '').localeCompare(String(a.correlativo ?? ''));
    });
  }
}
