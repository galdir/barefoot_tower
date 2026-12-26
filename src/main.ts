import './style.css';
import { mountGame } from './game/app.js';

const root = document.getElementById('app');
if (!root) {
  throw new Error('Root element #app not found');
}

void mountGame(root);
