/**
 * Login y registro en dos columnas: a la izquierda un panel coral con el logo,
 * la frase y una ilustración; a la derecha el formulario. En el celular el
 * panel va arriba, más bajo y sin ilustración.
 */
import Link from 'next/link';
import { APP_NAME, AUTH_PANEL_LINE, AUTH_PANEL_TITLE } from '@/lib/brand';
import { BrandMark } from './Icons';

export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-layout">
      <div className="auth-panel">
        <Link href="/" className="auth-panel-brand">
          <BrandMark size={44} />
          <span>{APP_NAME}</span>
        </Link>
        <div className="auth-panel-message">
          <p className="auth-panel-title">{AUTH_PANEL_TITLE}</p>
          <p className="auth-panel-line">{AUTH_PANEL_LINE}</p>
        </div>
        <DogWithPin />
      </div>
      <div className="auth-content">
        {children}
        <p className="auth-extra">
          <Link href="/diagnostico">Diagnóstico</Link>
        </p>
      </div>
    </div>
  );
}

/** Huellita para el rastro de la ilustración. */
function Paw({ x, y, rotate }: { x: number; y: number; rotate: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate})`}>
      <ellipse cx="0" cy="2" rx="4.2" ry="3.4" />
      <circle cx="-4.6" cy="-3" r="1.7" />
      <circle cx="-1.6" cy="-5.6" r="1.7" />
      <circle cx="1.6" cy="-5.6" r="1.7" />
      <circle cx="4.6" cy="-3" r="1.7" />
    </g>
  );
}

/** Ilustración propia: un perro sentado con su collar y el pin del mapa. */
function DogWithPin() {
  return (
    <svg
      className="auth-panel-art"
      viewBox="0 0 360 240"
      aria-hidden="true"
      focusable="false"
    >
      {/* Suelo */}
      <ellipse cx="180" cy="204" rx="160" ry="14" className="art-soft" />

      {/* Rastro de huellas del perro al pin */}
      <g className="art-trail">
        <Paw x={214} y={196} rotate={80} />
        <Paw x={238} y={186} rotate={70} />
        <Paw x={258} y={198} rotate={85} />
      </g>

      {/* Pin del mapa con señal */}
      <ellipse
        cx="300"
        cy="198"
        rx="30"
        ry="8"
        className="art-ring"
        fill="none"
      />
      {/* El grupo de afuera flota (CSS); el de adentro ubica y escala el pin. */}
      <g className="art-pin">
        <g transform="translate(259 118) scale(1.7)">
          <path
            className="art-white"
            d="M24 3C14.6 3 7 10.4 7 19.6c0 11.8 14.4 24 16 25.3a1.6 1.6 0 0 0 2 0C26.6 43.6 41 31.4 41 19.6 41 10.4 33.4 3 24 3z"
          />
          <g className="art-panel">
            <ellipse cx="24" cy="24.5" rx="6" ry="4.8" />
            <circle cx="16.8" cy="18" r="2.6" />
            <circle cx="21.2" cy="13.4" r="2.6" />
            <circle cx="26.8" cy="13.4" r="2.6" />
            <circle cx="31.2" cy="18" r="2.6" />
          </g>
        </g>
      </g>

      {/* Perro sentado, mirando al pin */}
      <path
        d="M80 184 C 52 180, 44 152, 60 136"
        className="art-tail"
        fill="none"
      />
      <rect
        x="138"
        y="138"
        width="15"
        height="60"
        rx="7.5"
        className="art-shade"
      />
      <ellipse cx="148" cy="197" rx="11" ry="6" className="art-shade" />
      <ellipse
        cx="128"
        cy="150"
        rx="30"
        ry="46"
        transform="rotate(25 128 150)"
        className="art-white"
      />
      <ellipse cx="100" cy="176" rx="34" ry="26" className="art-white" />
      <ellipse cx="94" cy="168" rx="13" ry="9" className="art-ear" />
      <ellipse cx="118" cy="198" rx="19" ry="6" className="art-white" />
      <rect
        x="154"
        y="138"
        width="15"
        height="60"
        rx="7.5"
        className="art-white"
      />
      <ellipse cx="166" cy="197" rx="11" ry="6" className="art-white" />
      <circle cx="160" cy="96" r="26" className="art-white" />
      <ellipse cx="186" cy="106" rx="17" ry="12" className="art-white" />
      <path
        d="M152 74 C 138 68, 128 86, 132 104 C 134 116, 146 118, 150 106 C 153 96, 156 84, 152 74 Z"
        className="art-ear"
      />
      <ellipse cx="201" cy="101" rx="5" ry="4" className="art-dark" />
      <path d="M189 114 q6 4 11 -1" className="art-mouth" fill="none" />
      <circle cx="171" cy="90" r="3.4" className="art-dark" />
      {/*
       * Collar: banda curva que rodea el cuello, de la nuca (bajo la oreja) a la
       * garganta, y la medalla colgando del centro de su borde de abajo.
       */}
      <path
        d="M138 108 Q 144 124 153 122.5"
        className="art-collar-band"
        fill="none"
      />
      <rect
        x="140.9"
        y="122"
        width="2.2"
        height="4"
        rx="1"
        className="art-collar"
      />
      <circle cx="142" cy="130.5" r="5.5" className="art-collar" />
      <circle cx="142" cy="130.5" r="2" className="art-panel" />
    </svg>
  );
}
