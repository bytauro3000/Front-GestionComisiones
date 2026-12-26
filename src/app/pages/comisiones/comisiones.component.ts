import { Component, HostListener, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import Swal from 'sweetalert2';
import {
  ComisionService,
  ComisionListado,
  CobrarPagos,
  PagoComision,
  RepartoComision
} from '../../services/comision.service';
import { AlertService } from '../../services/alert.service';
import { LoteService, Lote } from '../../services/lote.service';
import { ProyectoService, Proyecto } from '../../services/proyecto.service';
import { TokenService } from '../../auth/token.service';

@Component({
  selector: 'app-comisiones',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './comisiones.component.html',
  styleUrl: './comisiones.component.scss'
})
export class ComisionesComponent implements OnInit {

  comisiones: ComisionListado[] = [];
  cargando = false;
  filtroEstado = '';
  filtroProyecto: '' | number = '';
  filtroMz = '';
  filtroLt = '';
  proyectos: Proyecto[] = [];
  lotes: Lote[] = [];
  procesandoId: number | null = null;
  procesandoRecalculo = false;

  // Detalle / cobro
  detalleAbierto = false;
  cargandoDetalle = false;
  detalle: ComisionListado | null = null;
  pagosSeleccionados: number[] = [];

  // Formulario de cobro
  cobrando = false;
  fechaPago = '';
  formaPago = 'TRANSFERENCIA';
  referencia = '';
  notas = '';
  facturaSolArchivo: File | null = null;
  pagoParaFactura: PagoComision | null = null;
  subiendoFacturaPagoId: number | null = null;
  readonly esAsociado: boolean;

  // Visor de PDF dentro de la misma pestaña
  pdfModalAbierto = false;
  pdfModalTitulo = '';
  pdfModalUrl: SafeResourceUrl | null = null;
  pdfModalCargando = false;
  pdfModalError = '';
  pdfPaginas: string[] = [];
  private pdfModalRawUrl: string | null = null;
  private pdfModalRequest = 0;

  constructor(
    private comisionService: ComisionService,
    private loteService: LoteService,
    private proyectoService: ProyectoService,
    private alert: AlertService,
    tokenService: TokenService,
    private sanitizer: DomSanitizer
  ) {
    this.esAsociado = tokenService.esAsociado();
  }

  ngOnInit(): void {
    this.cargar();
    this.cargarCatalogos();
    this.fechaPago = this.hoy();
  }

  @HostListener('window:app:data-changed')
  onRealtimeChange(): void {
    this.cargar();
    this.cargarCatalogos();
  }

  private cargarCatalogos(): void {
    this.proyectoService.listar().subscribe({
      next: (d) => (this.proyectos = d),
      error: () => undefined
    });
    this.loteService.listar().subscribe({
      next: (d) => (this.lotes = d),
      error: () => undefined
    });
  }

  cargar(): void {
    this.cargando = true;
    this.comisionService.listar().subscribe({
      next: (data) => {
        this.comisiones = data;
        this.cargando = false;
      },
      error: () => {
        this.cargando = false;
        this.alert.toastError('Error al cargar las comisiones', 'Error');
      }
    });
  }

  get proyectosFiltro(): Proyecto[] {
    return [...this.proyectos].sort((a, b) =>
      (a.nombre || '').localeCompare(b.nombre || '', 'es', { sensitivity: 'base' }));
  }

  get comisionesFiltradas(): ComisionListado[] {
    let lista = this.comisiones;

    if (this.filtroEstado) {
      lista = lista.filter((c) => c.estado === this.filtroEstado);
    }

    if (this.filtroProyecto !== '' && this.filtroProyecto != null) {
      const idProyecto = Number(this.filtroProyecto);
      lista = lista.filter((c) => this.loteDe(c.idLote)?.idProyecto === idProyecto);
    }

    const mz = this.filtroMz.trim().toUpperCase();
    if (mz) {
      lista = lista.filter((c) => (this.loteDe(c.idLote)?.manzana || '').trim().toUpperCase() === mz);
    }

    const lt = this.filtroLt.trim().toUpperCase();
    if (lt) {
      lista = lista.filter((c) => (this.loteDe(c.idLote)?.numero || '').trim().toUpperCase() === lt);
    }

    return lista;
  }

  private loteDe(idLote: number): Lote | undefined {
    return this.lotes.find((l) => l.id === idLote);
  }

  // ── Detalle ───────────────────────────────────────────────────────────────

  abrirDetalle(c: ComisionListado): void {
    this.detalleAbierto = true;
    this.detalle = null;
    this.pagosSeleccionados = [];
    this.fechaPago = this.hoy();
    this.formaPago = 'TRANSFERENCIA';
    this.referencia = '';
    this.notas = '';
    this.facturaSolArchivo = null;
    this.pagoParaFactura = null;
    this.cargarDetalle(c.id);
  }

  cerrarDetalle(): void {
    this.cerrarPdfModal();
    this.detalleAbierto = false;
    this.detalle = null;
    this.pagosSeleccionados = [];
    this.facturaSolArchivo = null;
    this.pagoParaFactura = null;
  }

  private cargarDetalle(id: number): void {
    this.cargandoDetalle = true;
    this.comisionService.obtener(id).subscribe({
      next: (data) => {
        this.detalle = data;
        this.cargandoDetalle = false;
      },
      error: (err) => {
        this.cargandoDetalle = false;
        this.detalleAbierto = false;
        this.alert.toastError(err?.error?.mensaje || 'No se pudo cargar el detalle de la comisión', 'Error');
      }
    });
  }

  private recargarDetalle(id: number): void {
    this.comisionService.obtener(id).subscribe({
      next: (data) => (this.detalle = data),
      error: () => undefined
    });
  }

  // ── Selección de pagos ────────────────────────────────────────────────────

  togglePago(idPago: number, marcado: boolean): void {
    if (marcado) {
      if (!this.pagosSeleccionados.includes(idPago)) {
        this.pagosSeleccionados = [...this.pagosSeleccionados, idPago];
      }
    } else {
      this.pagosSeleccionados = this.pagosSeleccionados.filter((id) => id !== idPago);
    }
  }

  get pagosDetalle(): PagoComision[] {
    return this.detalle?.pagos ?? [];
  }

  get montoSeleccionado(): number {
    return this.pagosDetalle
      .filter((p) => p.estado === 'PENDIENTE' && this.pagosSeleccionados.includes(p.id))
      .reduce((acc, p) => acc + p.monto, 0);
  }

  get mostrarZonaCobro(): boolean {
    return this.pagosSeleccionados.length > 0 || (this.detalle?.pagosPendientes ?? 0) > 0;
  }

  // ── Cobrar ────────────────────────────────────────────────────────────────

  cobrar(): void {
    const det = this.detalle;
    if (this.cobrando || !det) return;

    if (this.pagosSeleccionados.length === 0) {
      this.alert.toastWarning('Seleccione al menos un pago pendiente');
      return;
    }
    if (!this.fechaPago) {
      this.alert.toastWarning('Indique la fecha de pago');
      return;
    }

    const dto: CobrarPagos = {
      pagos: [...this.pagosSeleccionados],
      fechaPago: this.fechaPago,
      formaPago: this.formaPago,
      referencia: this.referencia.trim() || undefined,
      notas: this.notas.trim() || undefined
    };

    const idComision = det.id;
    const archivoFactura = this.facturaSolArchivo;
    const pagosCobrados = [...this.pagosSeleccionados];
    this.cobrando = true;
    this.comisionService.cobrar(idComision, dto).subscribe({
      next: () => {
        this.pagosSeleccionados = [];
        this.fechaPago = this.hoy();
        this.formaPago = 'TRANSFERENCIA';
        this.referencia = '';
        this.notas = '';
        if (!archivoFactura) {
          this.cobrando = false;
          this.alert.success('Cobro registrado');
          this.cargar();
          this.recargarDetalle(idComision);
          return;
        }
        this.comisionService.registrarFacturaExterna(idComision, pagosCobrados, archivoFactura).subscribe({
          next: (actualizada) => {
            this.cobrando = false;
            this.facturaSolArchivo = null;
            this.detalle = actualizada;
            const idx = this.comisiones.findIndex(c => c.id === actualizada.id);
            if (idx >= 0) this.comisiones[idx] = actualizada;
            this.alert.success('Cobro registrado con factura SOL adjunta', 'Cobro registrado');
            this.cargar();
          },
          error: (err) => {
            this.cobrando = false;
            this.facturaSolArchivo = null;
            this.alert.toastError(
              (err?.error?.mensaje || 'No se pudo registrar el PDF de la factura SOL')
                + ' (el cobro sí quedó registrado)',
              'Aviso', { timeOut: 8000 });
            this.cargar();
            this.recargarDetalle(idComision);
          }
        });
      },
      error: (err) => {
        this.cobrando = false;
        this.alert.toastError(err?.error?.mensaje || 'No se pudo registrar el cobro', 'Error');
      }
    });
  }

  onFacturaSolSeleccionada(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files && input.files.length ? input.files[0] : null;
    if (file && !file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      input.value = '';
      this.facturaSolArchivo = null;
      this.alert.toastWarning('Seleccione un archivo PDF');
      return;
    }
    this.facturaSolArchivo = file;
    input.value = '';
  }

  verFacturaSolSeleccionada(): void {
    if (!this.facturaSolArchivo) return;
    void this.abrirPdfModal(this.facturaSolArchivo, this.facturaSolArchivo.name);
  }

  quitarFacturaSolSeleccionada(): void {
    this.facturaSolArchivo = null;
  }

  private async abrirPdfModal(archivo: Blob, titulo: string): Promise<void> {
    const peticion = ++this.pdfModalRequest;
    this.limpiarPdfActual();
    this.pdfModalAbierto = true;
    this.pdfModalTitulo = titulo;
    this.pdfModalCargando = true;
    this.pdfModalRawUrl = URL.createObjectURL(archivo);
    this.pdfModalUrl = this.sanitizer.bypassSecurityTrustResourceUrl(this.pdfModalRawUrl);

    try {
      const pdfjs = await import('pdfjs-dist');
      if (peticion !== this.pdfModalRequest) return;
      pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
      const datos = await archivo.arrayBuffer();
      const documento = await pdfjs.getDocument({ data: new Uint8Array(datos) }).promise;
      const paginas: string[] = [];
      const anchoCss = Math.min(960, Math.max(280, window.innerWidth - 48));
      const dpr = Math.min(2.5, Math.max(1.5, window.devicePixelRatio || 1));

      for (let num = 1; num <= documento.numPages; num++) {
        const pagina = await documento.getPage(num);
        const base = pagina.getViewport({ scale: 1 });
        const escala = Math.min(3.5, Math.max(1.2, (anchoCss / base.width) * dpr));
        const viewport = pagina.getViewport({ scale: escala });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas no disponible');
        await pagina.render({ canvasContext: ctx, viewport }).promise;
        paginas.push(canvas.toDataURL('image/jpeg', 0.95));
        canvas.width = 1;
        canvas.height = 1;
        if (peticion !== this.pdfModalRequest) return;
      }

      if (peticion !== this.pdfModalRequest) return;
      this.pdfPaginas = paginas;
      this.pdfModalCargando = false;
    } catch (e) {
      console.warn('[Comisiones] No se pudo renderizar el PDF:', e);
      if (peticion === this.pdfModalRequest) {
        this.pdfModalCargando = false;
        this.pdfModalError = 'No se pudo renderizar la vista previa. Usa "Abrir en nueva pestaña".';
      }
    }
  }

  private limpiarPdfActual(): void {
    this.pdfPaginas = [];
    this.pdfModalError = '';
    this.pdfModalCargando = false;
    this.pdfModalUrl = null;
    if (this.pdfModalRawUrl) {
      URL.revokeObjectURL(this.pdfModalRawUrl);
      this.pdfModalRawUrl = null;
    }
  }

  cerrarPdfModal(): void {
    this.pdfModalRequest++;
    this.pdfModalAbierto = false;
    this.pdfModalTitulo = '';
    this.limpiarPdfActual();
  }

  abrirPdfNuevaPestana(): void {
    if (!this.pdfModalRawUrl) return;
    window.open(this.pdfModalRawUrl, '_blank');
  }

  // ── Recalcular plan de pagos ───────────────────────────────────────────────

  recalcularPlanPagos(): void {
    const det = this.detalle;
    if (!det || this.procesandoRecalculo || this.cobrando) return;
    Swal.fire({
      title: 'Recalcular plan de pagos',
      html: `Se eliminarán los pagos <strong>pendientes</strong> de la comisión <strong>#${det.id}</strong> y se generarán de nuevo según el costo total, inicial, modalidad y parámetros actuales.<br><br>` +
            `<small>No se permite si existen pagos cobrados, facturados o incluidos en liquidaciones.</small>`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, recalcular',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#4338ca'
    }).then((result) => {
      if (!result.isConfirmed) return;
      this.procesandoRecalculo = true;
      this.comisionService.recalcularPlan(det.id).subscribe({
        next: (actualizada) => {
          this.procesandoRecalculo = false;
          this.detalle = actualizada;
          this.pagosSeleccionados = [];
          this.facturaSolArchivo = null;
          this.pagoParaFactura = null;
          const idx = this.comisiones.findIndex(c => c.id === actualizada.id);
          if (idx >= 0) {
            this.comisiones[idx] = actualizada;
          }
          this.alert.success('Plan de pagos recalculado', 'Comisión actualizada');
          this.cargar();
        },
        error: (err) => {
          this.procesandoRecalculo = false;
          this.alert.toastError(err?.error?.mensaje || 'No se pudo recalcular el plan de pagos', 'Error');
        }
      });
    });
  }

  // ── Factura SOL (PDF) por pago ya cobrado ─────────────────────────────────

  seleccionarFacturaPago(p: PagoComision, input: HTMLInputElement): void {
    if (this.subiendoFacturaPagoId != null) return;
    this.pagoParaFactura = p;
    input.value = '';
    input.click();
  }

  onFacturaPagoSeleccionada(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files && input.files.length ? input.files[0] : null;
    const p = this.pagoParaFactura;
    this.pagoParaFactura = null;
    if (!file || !p || !this.detalle) return;
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      this.alert.toastWarning('Seleccione un archivo PDF');
      return;
    }
    this.subirFacturaPago(this.detalle.id, p, file);
  }

  private subirFacturaPago(idComision: number, p: PagoComision, file: File): void {
    this.subiendoFacturaPagoId = p.id;
    this.comisionService.registrarFacturaExterna(idComision, [p.id], file).subscribe({
      next: (actualizada) => {
        this.subiendoFacturaPagoId = null;
        this.detalle = actualizada;
        const idx = this.comisiones.findIndex(c => c.id === actualizada.id);
        if (idx >= 0) this.comisiones[idx] = actualizada;
        this.alert.toastSuccess('Factura SOL registrada: ' + file.name, 'Factura SOL');
      },
      error: (err) => {
        this.subiendoFacturaPagoId = null;
        this.alert.toastError(err?.error?.mensaje || 'No se pudo registrar la factura SOL', 'Error');
      }
    });
  }

  verFacturaExterna(p: PagoComision): void {
    if (!p.idFacturaExterna || this.subiendoFacturaPagoId != null) return;
    this.subiendoFacturaPagoId = p.id;
    this.comisionService.descargarFacturaExterna(p.idFacturaExterna).subscribe({
      next: (blob) => {
        this.subiendoFacturaPagoId = null;
        void this.abrirPdfModal(blob, 'Factura SOL');
      },
      error: (err) => {
        this.subiendoFacturaPagoId = null;
        this.alert.toastError(err?.error?.mensaje || 'No se pudo abrir la factura SOL', 'Error');
      }
    });
  }

  // ── Revertir ──────────────────────────────────────────────────────────────

  revertir(p: PagoComision): void {
    if (!this.detalle) return;
    const idComision = this.detalle.id;

    Swal.fire({
      title: 'Revertir pago',
      html: `¿Revertir el pago de <strong>${this.etiquetaTipoPago(p)}</strong> por <strong>${this.moneda(p.monto)}</strong>?<br><small>El pago volverá a estado pendiente.</small>`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, revertir',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#ef4444'
    }).then((result) => {
      if (!result.isConfirmed) return;
      this.procesandoId = p.id;
      this.comisionService.revertir(idComision, p.id).subscribe({
        next: () => {
          this.procesandoId = null;
          this.alert.success('Pago revertido');
          this.pagosSeleccionados = this.pagosSeleccionados.filter((id) => id !== p.id);
          this.cargar();
          this.recargarDetalle(idComision);
        },
        error: (err) => {
          this.procesandoId = null;
          this.alert.toastError(err?.error?.mensaje || 'No se pudo revertir el pago', 'Error');
        }
      });
    });
  }

  // ── Marcar pago como ya facturado en SOL (no facturar) ────────────────────

  marcarFacturadoExterno(p: PagoComision): void {
    const det = this.detalle;
    if (!det || this.procesandoId != null) return;
    const nuevoEstado = !p.facturadoExterno;
    if (!nuevoEstado) {
      this.aplicarFacturadoExterno(det, p, false);
      return;
    }
    Swal.fire({
      title: '¿Marcar como ya facturado en SOL?',
      html: `El pago de <strong>${this.etiquetaTipoPago(p)}</strong> por <strong>${this.moneda(p.monto)}</strong>
             dejará de aparecer en <strong>Emitir factura</strong>.<br><br>
             <small>No se generará ninguna factura. Puedes deshacerlo con <strong>Quitar</strong> en esta misma tabla.</small>`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, marcar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#d97706'
    }).then((result) => {
      if (result.isConfirmed) {
        this.aplicarFacturadoExterno(det, p, true);
      }
    });
  }

  private aplicarFacturadoExterno(det: ComisionListado, p: PagoComision, nuevoEstado: boolean): void {
    this.procesandoId = p.id;
    this.comisionService.marcarFacturadoExterno(det.id, p.id, nuevoEstado).subscribe({
      next: (actualizada) => {
        this.procesandoId = null;
        this.detalle = actualizada;
        const idx = this.comisiones.findIndex(c => c.id === actualizada.id);
        if (idx >= 0) this.comisiones[idx] = actualizada;
        this.alert.toastSuccess(
          nuevoEstado
            ? 'Pago marcado como ya facturado en SOL (no aparecerá para facturar)'
            : 'Pago habilitado nuevamente para facturación',
          'Facturación'
        );
      },
      error: (err) => {
        this.procesandoId = null;
        this.alert.toastError(err?.error?.mensaje || 'No se pudo actualizar el pago', 'Error');
      }
    });
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  hoy(): string {
    const d = new Date();
    const mes = String(d.getMonth() + 1).padStart(2, '0');
    const dia = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${mes}-${dia}`;
  }

  claseEstado(estado: string): string {
    switch (estado) {
      case 'PAGADA':
        return 'badge-activo';
      case 'PAGADA_PARCIAL':
        return 'badge-info';
      default:
        return 'badge-warning';
    }
  }

  etiquetaEstado(estado: string): string {
    switch (estado) {
      case 'PAGADA':
        return 'Pagada';
      case 'PAGADA_PARCIAL':
        return 'Pagada parcial';
      default:
        return 'Pendiente';
    }
  }

  etiquetaTipoPago(p: PagoComision): string {
    switch (p.tipo) {
      case 'ANTICIPO':
        return 'Anticipo';
      case 'TOTAL':
        return 'Total';
      default:
        return p.numeroCuota != null ? `Cuota #${p.numeroCuota}` : 'Cuota';
    }
  }

  // ── Reparto con socios ────────────────────────────────────────────────────

  repartosDe(c: ComisionListado): RepartoComision[] {
    return c.repartos ?? [];
  }

  nombresSocios(c: ComisionListado): string {
    const repartos = this.repartosDe(c);
    return repartos.length ? repartos.map((r) => r.socioNombre).join(', ') : '';
  }

  detalleReparto(r: RepartoComision, c: ComisionListado): string {
    const partes: string[] = [];
    if (r.participaInicial) {
      partes.push('inicial ' + this.etiquetaShareInicial(r, c));
    }
    if (r.participaCuotas) {
      partes.push('letras ' + this.etiquetaShareCuota(r, c));
    }
    return partes.length ? partes.join(' · ') : '';
  }

  private etiquetaShareInicial(r: RepartoComision, c: ComisionListado): string {
    if (r.montoInicial != null) {
      return this.moneda(r.montoInicial);
    }
    const pct = (r.porcentajeInicial ?? 0) * 100;
    const monto = (c.montoAnticipo || 0) * (r.porcentajeInicial ?? 0);
    return `${pct.toFixed(0)}% (${this.moneda(monto)})`;
  }

  private etiquetaShareCuota(r: RepartoComision, c: ComisionListado): string {
    if (r.montoCuotaSocio != null) {
      return `${this.moneda(r.montoCuotaSocio)}/letra`;
    }
    const pct = (r.porcentajeCuotas ?? 0) * 100;
    const monto = (c.montoCuota || 0) * (r.porcentajeCuotas ?? 0);
    return `${pct.toFixed(0)}% (${this.moneda(monto)}/letra)`;
  }

  moneda(v: number): string {
    return '$ ' + new Intl.NumberFormat('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(v || 0);
  }
}
