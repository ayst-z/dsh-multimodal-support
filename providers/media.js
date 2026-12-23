// Media generation engine entry point for the host tool layer.
// Supported protocols cover the presets defined in ./media-presets.js.
export { generateMedia } from './media/engine.js';
export {
  validateMediaPrompt, mediaGeneratorId, mediaModelIdOf, mediaOptionSpec, mappedMediaOptionSpec, validMediaOption, mediaSpeechDelivery
} from './media/registry.js';
export { default } from './media/engine.js';
