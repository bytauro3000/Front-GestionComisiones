import { Component, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-proforma-publica',
  standalone: true,
  template: `
    <main style="min-height:100vh;display:grid;place-items:center;padding:24px;font-family:system-ui,sans-serif;background:#f3f5f9;color:#0f172a">
      <div style="text-align:center">
        <p style="margin:0 0 12px;font-size:18px;font-weight:600">Abriendo proforma…</p>
        <a [href]="pdfUrl" style="color:#4338ca;font-weight:700">Abrir PDF</a>
      </div>
    </main>
  `
})
export class ProformaPublicaComponent implements OnInit {
  pdfUrl = '';

  constructor(private route: ActivatedRoute) { }

  ngOnInit(): void {
    const token = this.route.snapshot.paramMap.get('token') || '';
    if (!token) return;
    this.pdfUrl = `${environment.apiUrl}/api/proformas/pdf-publico/${encodeURIComponent(token)}`;
    window.location.replace(this.pdfUrl);
  }
}
