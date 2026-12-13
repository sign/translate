import {Injectable} from '@angular/core';
import {PathLocationStrategy} from '@angular/common';

// GitHub Pages serves each prerendered route as <route>/index.html and 301s the slashless URL.
@Injectable()
export class TrailingSlashLocationStrategy extends PathLocationStrategy {
  override prepareExternalUrl(internal: string): string {
    return super.prepareExternalUrl(internal).replace(/^([^?#]*[^/?#])(?=[?#]|$)/, '$1/');
  }
}
