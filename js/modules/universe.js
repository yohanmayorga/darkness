import {
  renderUniverseStageHTML,
  mountUniverseStage,
  destroyUniverseStage
} from '../components/universeStage.js?v=1.5.0';

/**
 * Módulo Universe — Plataforma Unificada Planeta ↔ Espacio.
 * Todo parte de la Tierra interactiva a pantalla completa; las capas espaciales
 * (Clima, Asteroides NASA NeoWs y futuras APIs) comparten el mismo lienzo, cámara
 * y transiciones continuas de altitud.
 */
export function renderUniverse(container) {
  destroyUniverseStage();
  container.innerHTML = renderUniverseStageHTML();
  mountUniverseStage(container);
}
