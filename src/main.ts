import './styles.css';
import { Game } from './game/game';

const canvas = document.querySelector<HTMLCanvasElement>('#game');
const ui = document.querySelector<HTMLElement>('#ui');
if (!canvas || !ui) throw new Error('MathMaze: missing #game or #ui element');

const game = new Game(canvas, ui);

// `?debug` exposes the game object for automated play-testing from the console.
if (new URLSearchParams(location.search).has('debug')) {
  (window as unknown as { mathmaze: Game }).mathmaze = game;
}
