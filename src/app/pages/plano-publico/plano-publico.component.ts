import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Meta } from '@angular/platform-browser';
import { ActivatedRoute } from '@angular/router';
import { Subscription } from 'rxjs';
import { PlanoLotesComponent, LoteEstado } from '../../components/plano-lotes/plano-lotes.component';
import { LotePublico, PlanoPublico, PlanoPublicoService } from '../../services/plano-publico.service';
import { RealtimeService } from '../../services/realtime.service';
import { PLANOS_POR_PROGRAMA, PlanoConfig, planoParaProyecto } from '../../config/planos.config';

@Component({
  selector: 'app-plano-publico',
  standalone: true,
  imports: [CommonModule, PlanoLotesComponent],
  providers: [RealtimeService],
  templateUrl: './plano-publico.component.html',
  styleUrl: './plano-publico.component.scss'
})
export class PlanoPublicoComponent implements OnInit, OnDestroy {
  token = '';
  enlacePublico = typeof window !== 'undefined' ? window.location.href : '';
  proyecto = '';
  programa = '';
  plan: PlanoConfig | null = null;
  lotes: LoteEstado[] = [];

  cargando = true;
  error = '';
  actualizadoEn = '';

  private realtimeSub?: Subscription;
  private routeSub?: Subscription;
  private cargaId = 0;

  constructor(
    private route: ActivatedRoute,
    private planoService: PlanoPublicoService,
    private realtime: RealtimeService,
    private meta: Meta
  ) { }

  ngOnInit(): void {
    this.meta.updateTag({ name: 'robots', content: 'noindex, nofollow' });
    this.routeSub = this.route.paramMap.subscribe(params => {
      this.cargarToken(params.get('token') || '');
    });
  }

  ngOnDestroy(): void {
    this.routeSub?.unsubscribe();
    this.realtimeSub?.unsubscribe();
    this.realtime.disconnect();
  }

  private cargarToken(token: string): void {
    this.realtimeSub?.unsubscribe();
    this.realtimeSub = undefined;
    this.realtime.disconnect();

    this.token = token;
    this.enlacePublico = typeof window !== 'undefined' ? window.location.href : '';
    this.proyecto = '';
    this.programa = '';
    this.plan = null;
    this.lotes = [];
    this.error = '';
    this.cargando = true;
    this.actualizadoEn = '';

    if (!this.token) {
      this.error = 'Este enlace no es válido.';
      this.cargando = false;
      return;
    }

    this.cargar();
    this.realtime.connectPublic(this.token);
    this.realtimeSub = this.realtime.changes$.subscribe(() => this.cargar(false));
  }

  private cargar(mostrarCargando = true): void {
    if (mostrarCargando) {
      this.cargando = true;
    }

    const peticion = ++this.cargaId;
    this.planoService.obtener(this.token).subscribe({
      next: (data) => {
        if (peticion !== this.cargaId) return;
        this.aplicar(data);
      },
      error: () => {
        if (peticion !== this.cargaId) return;
        this.error = 'El enlace no existe o ya no está disponible.';
        this.cargando = false;
      }
    });
  }

  private aplicar(data: PlanoPublico): void {
    this.proyecto = data.proyecto;
    this.programa = data.programa;
    this.plan = planoParaProyecto(data.proyecto)
      ?? PLANOS_POR_PROGRAMA[data.programa]
      ?? null;

    const lotes = this.plan?.incluirTodos
      ? data.lotes.filter(l => !planoParaProyecto(l.programaNombre ?? '')?.proyecto)
      : this.plan?.proyecto
        ? data.lotes.filter(l => planoParaProyecto(l.programaNombre ?? '') === this.plan)
        : data.lotes.filter(l => !planoParaProyecto(l.programaNombre ?? '')?.proyecto);

    this.lotes = lotes.map((l: LotePublico) => ({
      programa: l.programa,
      programaNombre: l.programaNombre,
      manzana: l.manzana,
      numero: l.numero,
      estado: l.estado
    }));

    if (!this.plan) {
      this.error = 'El plano no está disponible para este proyecto.';
    }

    this.actualizadoEn = new Date().toLocaleTimeString('es-PE', {
      hour: '2-digit',
      minute: '2-digit'
    });
    this.cargando = false;
  }

  /** Conteos por programa para la leyenda (Villa Familia y Prudencia V). */
  conteosPlano(): {
    vf: { vendidos: number; separados: number; libres: number };
    pv: { vendidos: number; separados: number; libres: number };
  } {
    return {
      vf: this.contarPrograma('VF'),
      pv: this.contarPrograma('PV')
    };
  }

  private contarPrograma(programa: string):
      { vendidos: number; separados: number; libres: number } {
    const prog = programa.trim().toUpperCase();
    let vendidos = 0, separados = 0, libres = 0;
    for (const l of this.lotes) {
      if ((l.programa || '').trim().toUpperCase() !== prog) {
        continue;
      }
      const estado = String(l.estado || '').toUpperCase();
      if (l.ventaActiva || estado === 'VENDIDO') vendidos++;
      else if (estado === 'RESERVADO' || estado === 'SEPARADO') separados++;
      else libres++;
    }
    return { vendidos, separados, libres };
  }
}
