'use client';

import { ArrowForward, PauseOutlined, PlayArrowOutlined } from '@mui/icons-material';
import { Button, Card, CardContent, Typography } from '@mui/material';
import Link from 'next/link';
import { useId } from 'react';

interface SalesCompanionProps {
  todayOrders?: number;
  animate: boolean;
  reducedMotion: boolean;
  onMotionChange: (enabled: boolean) => void;
}

export default function SalesCompanion({ todayOrders, animate, reducedMotion, onMotionChange }: SalesCompanionProps) {
  const gradientId = useId().replace(/:/g, '');
  const hasOrders = todayOrders !== undefined && todayOrders > 0;
  return (
    <Card component="section" className="motivation-card" aria-label="Mascotte du tableau de bord">
      <CardContent className="motivation-content">
        <div className="motivation-scene">
          <svg viewBox="45 15 210 155" fill="none" role="img" aria-label="Mascotte de la boutique : un sac souriant">
            <defs>
              <linearGradient id={gradientId} x1="110" y1="60" x2="195" y2="145" gradientUnits="userSpaceOnUse">
                <stop stopColor="#9CC4AC" />
                <stop offset="1" stopColor="#3C7964" />
              </linearGradient>
            </defs>
            <ellipse cx="150" cy="155" rx="59" ry="8" fill="#294D3E" opacity=".09" />
            <circle cx="150" cy="91" r="69" fill="#9DC5AC" opacity=".12" />
            <path className="mascot-spark" d="M67 61L70 69L78 72L70 75L67 83L64 75L56 72L64 69Z" fill="#83A890" />
            <path className="mascot-spark" d="M227 36L230 44L238 47L230 50L227 58L224 50L216 47L224 44Z" fill="#BFA77C" />
            <circle className="mascot-spark" cx="238" cy="119" r="4" fill="#8CB4A0" />
            <circle className="mascot-spark" cx="82" cy="125" r="3" fill="#BFA77C" />
            <g className="mascot-body">
              <path d="M127 137L124 149" stroke="#315D4B" strokeWidth="9" strokeLinecap="round" />
              <path d="M170 137L174 149" stroke="#315D4B" strokeWidth="9" strokeLinecap="round" />
              <ellipse cx="120" cy="150" rx="12" ry="5" fill="#315D4B" />
              <ellipse cx="179" cy="150" rx="12" ry="5" fill="#315D4B" />
              <path d="M108 99Q88 102 91 119" stroke="#4F8A70" strokeWidth="9" strokeLinecap="round" />
              <g className="mascot-arm">
                <path d="M187 100Q210 97 207 75" stroke="#4F8A70" strokeWidth="9" strokeLinecap="round" />
                <path d="M203 75L199 68M207 74L208 64M211 76L216 70" stroke="#4F8A70" strokeWidth="5" strokeLinecap="round" />
              </g>
              <path d="M126 68V55C126 26 173 26 173 55V68" stroke="#386B54" strokeWidth="9" strokeLinecap="round" />
              <path d="M109 64Q150 57 188 64L196 129Q197 143 182 144H117Q102 144 103 129Z" fill={`url(#${gradientId})`} />
              <path d="M109 65L104 130Q103 143 116 144H124L122 63Z" fill="#B6D2B7" opacity=".36" />
              <path d="M122 67Q151 63 178 67" stroke="#DCF0D9" strokeWidth="3" strokeLinecap="round" opacity=".6" />
              <g className="mascot-eyes">
                <ellipse cx="136" cy="101" rx="5" ry="7" fill="#183E31" />
                <ellipse cx="166" cy="101" rx="5" ry="7" fill="#183E31" />
                <circle cx="138" cy="99" r="1.6" fill="white" />
                <circle cx="168" cy="99" r="1.6" fill="white" />
              </g>
              <ellipse cx="124" cy="113" rx="7" ry="3" fill="#D2DEB8" opacity=".65" />
              <ellipse cx="177" cy="113" rx="7" ry="3" fill="#D2DEB8" opacity=".65" />
              <path d="M141 116Q151 127 162 116" stroke="#234D3C" strokeWidth="3" strokeLinecap="round" />
            </g>
          </svg>
        </div>
        <div className="motivation-message">
          <Typography variant="overline" color="text.secondary">Votre mascotte · L’élan du jour</Typography>
          <Typography variant="h6" sx={{ mb: .75 }}>{hasOrders ? 'Un bel élan. On continue ?' : 'Votre prochaine vente commence ici.'}</Typography>
          <Typography variant="body2" color="text.secondary">
            {hasOrders ? `${todayOrders} commande${todayOrders > 1 ? 's' : ''} aujourd’hui. Chaque client bien accompagné compte.` : 'Un produit à présenter, un client à accompagner. À vous de jouer.'}
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }} role="status">
            {reducedMotion ? 'Mascotte immobile : le mouvement réduit est activé sur votre appareil.' : animate ? 'Animation active' : 'Animation en pause — cliquez sur « Animer la mascotte ».'}
          </Typography>
        </div>
        <div className="motivation-actions">
          <Button
            variant="outlined"
            size="small"
            disabled={reducedMotion}
            onClick={() => onMotionChange(!animate)}
            startIcon={animate ? <PauseOutlined /> : <PlayArrowOutlined />}
          >
            {reducedMotion ? 'Mouvement réduit' : animate ? 'Mettre en pause' : 'Animer la mascotte'}
          </Button>
          <Button component={Link} href="/live" size="small" endIcon={<ArrowForward sx={{ fontSize: 17 }} />}>Ouvrir la vente en live</Button>
        </div>
      </CardContent>
    </Card>
  );
}
