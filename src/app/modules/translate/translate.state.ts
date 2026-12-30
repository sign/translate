import {inject, Injectable} from '@angular/core';
import {Action, NgxsOnInit, State, StateContext, Store} from '@ngxs/store';
import {
  ChangeTranslation,
  CopySignedLanguageVideo,
  CopySpokenLanguageText,
  DescribeSignWritingSign,
  DownloadSignedLanguageVideo,
  FlipTranslationDirection,
  SetInputMode,
  SetSignedLanguage,
  SetSignedLanguageVideo,
  SetSignWritingText,
  SetSpokenLanguage,
  SetSpokenLanguageText,
  ShareSignedLanguageVideo,
  SuggestAlternativeText,
  UploadPoseFile,
} from './translate.actions';
import {TranslationService} from './translate.service';
import {SetVideo, StartCamera, StopVideo} from '../../core/modules/ngxs/store/video/video.actions';
import {catchError, EMPTY, filter, Observable, of} from 'rxjs';
import {PoseViewerSetting} from '../settings/settings.state';
import {tap} from 'rxjs/operators';
import {SignWritingService} from '../sign-writing/sign-writing.service';
import {SignWritingTranslationService} from './signwriting-translation.service';
import {LanguageDetectionService} from './language-detection/language-detection.service';
import type {Pose} from 'pose-format';
import {EstimatedPose} from '../pose/pose.state';
import {StoreFramePose} from '../pose/pose.actions';
import {PoseService} from '../pose/pose.service';
import {getUrlParams} from '../../core/helpers/url';
import {FrameCacheService} from '../../core/services/frame-cache.service';
import {
  resolveInitialLanguagePreferences,
  saveSignedLanguagePreference,
  saveSpokenLanguagePreference,
  suggestSignedLanguageForSpoken,
} from './language-preferences';

export type InputMode = 'webcam' | 'upload' | 'text';

export interface SignWritingObj {
  fsw: string;
  description?: string;
  illustration?: string;
}

export interface TranslateStateModel {
  spokenToSigned: boolean;
  inputMode: InputMode;

  spokenLanguage: string;
  signedLanguage: string;
  detectedLanguage: string;
  suggestedSignedLanguage?: string;

  spokenLanguageText: string;
  normalizedSpokenLanguageText?: string;
  spokenLanguageSentences: string[];

  signWriting: SignWritingObj[];

  signedLanguagePose: string | Pose; // TODO: use Pose object instead of URL
  signedLanguageVideo: string;
}

const initialState: TranslateStateModel = {
  spokenToSigned: true,
  inputMode: 'text',

  spokenLanguage: 'en',
  signedLanguage: 'ase',
  detectedLanguage: null,
  suggestedSignedLanguage: null,

  spokenLanguageText: '',
  normalizedSpokenLanguageText: null,
  spokenLanguageSentences: [],

  signWriting: [],

  signedLanguagePose: null,
  signedLanguageVideo: null,
};

@Injectable()
@State<TranslateStateModel>({
  name: 'translate',
  defaults: initialState,
})
export class TranslateState implements NgxsOnInit {
  private store = inject(Store);
  private service = inject(TranslationService);
  private swService = inject(SignWritingTranslationService);
  private poseService = inject(PoseService);
  private languageDetectionService = inject(LanguageDetectionService);
  private frameCache = inject(FrameCacheService);
  private hasExplicitSignedLanguage = false;

  poseViewerSetting$!: Observable<PoseViewerSetting>;
  pose$!: Observable<EstimatedPose>;

  constructor() {
    this.poseViewerSetting$ = this.store.select<PoseViewerSetting>(state => state.settings.poseViewer);
    this.pose$ = this.store.select<EstimatedPose>(state => state.pose.pose);
  }

  ngxsOnInit(context: StateContext<TranslateStateModel>): any {
    this.initFromUrl(context);

    context.dispatch(ChangeTranslation);

    // Reset video whenever viewer setting changes
    this.poseViewerSetting$.pipe(tap(() => context.dispatch(new SetSignedLanguageVideo(null)))).subscribe();
  }

  initFromUrl({dispatch, patchState}: StateContext<TranslateStateModel>) {
    const urlParams = getUrlParams();
    const urlSignedLanguage = urlParams.get('sil');
    const urlSpokenLanguage = urlParams.get('spl');
    const resolved = resolveInitialLanguagePreferences({
      urlSpokenLanguage,
      urlSignedLanguage,
      supportedSpokenLanguages: this.service.spokenLanguages,
      supportedSignedLanguages: this.service.signedLanguages,
    });
    this.hasExplicitSignedLanguage = resolved.hasExplicitSignedPreference;
    const matchedSigned = suggestSignedLanguageForSpoken(resolved.spokenLanguage, this.service.signedLanguages);
    patchState({
      spokenLanguage: resolved.spokenLanguage,
      signedLanguage: resolved.signedLanguage,
      suggestedSignedLanguage:
        matchedSigned && matchedSigned !== resolved.signedLanguage ? matchedSigned : null,
    });
    const urlTextParam = urlParams.get('text');
    if (urlTextParam) {
      dispatch(new SetSpokenLanguageText(urlTextParam));
    }
  }

  private computeSuggestedSignedLanguage(spokenOrDetected: string | null, currentSigned: string): string | null {
    const candidate = suggestSignedLanguageForSpoken(spokenOrDetected, this.service.signedLanguages);
    return candidate && candidate !== currentSigned ? candidate : null;
  }

  @Action(FlipTranslationDirection)
  async flipTranslationMode({getState, patchState, dispatch}: StateContext<TranslateStateModel>): Promise<void> {
    const {spokenToSigned, spokenLanguage, signedLanguage, detectedLanguage, signedLanguageVideo} = getState();
    patchState({
      spokenToSigned: !spokenToSigned,
      // Collapse detected language if used
      spokenLanguage: spokenLanguage ?? detectedLanguage,
      signedLanguage: signedLanguage ?? detectedLanguage,
      detectedLanguage: null,
      suggestedSignedLanguage: null,
      signedLanguageVideo: null,
    });

    if (spokenToSigned) {
      if (signedLanguageVideo) {
        dispatch([new SetInputMode('upload'), new SetVideo(signedLanguageVideo)]);
      } else {
        dispatch(new SetInputMode('webcam'));
      }
    } else {
      dispatch(new SetInputMode('text'));
    }
  }

  @Action(SetInputMode)
  async setInputMode(
    {patchState, getState, dispatch}: StateContext<TranslateStateModel>,
    {mode}: SetInputMode
  ): Promise<void> {
    const {inputMode} = getState();
    if (inputMode === mode) {
      return;
    }

    patchState({inputMode: mode});

    dispatch([StopVideo, ChangeTranslation]);

    if (mode === 'webcam') {
      dispatch(StartCamera);
    }
  }

  async detectLanguage(
    spokenLanguageText: string,
    patchState: StateContext<TranslateStateModel>['patchState'],
    getState?: StateContext<TranslateStateModel>['getState']
  ) {
    if (spokenLanguageText.length === 0) {
      const current = getState?.();
      patchState({
        detectedLanguage: null,
        suggestedSignedLanguage: current
          ? this.computeSuggestedSignedLanguage(current.spokenLanguage, current.signedLanguage)
          : null,
      });
      return;
    }

    await this.languageDetectionService.init();
    const detectedLanguage = await this.languageDetectionService.detectSpokenLanguage(spokenLanguageText);
    if (!getState) {
      patchState({detectedLanguage});
      return;
    }

    const {spokenLanguage, signedLanguage} = getState();
    if (!spokenLanguage && detectedLanguage) {
      const matched = suggestSignedLanguageForSpoken(detectedLanguage, this.service.signedLanguages);
      if (matched && !this.hasExplicitSignedLanguage && matched !== signedLanguage) {
        patchState({detectedLanguage, signedLanguage: matched, suggestedSignedLanguage: null});
        return;
      }
      patchState({
        detectedLanguage,
        suggestedSignedLanguage: matched && matched !== signedLanguage ? matched : null,
      });
      return;
    }

    const basisSpoken = spokenLanguage ?? detectedLanguage;
    patchState({
      detectedLanguage,
      suggestedSignedLanguage: this.computeSuggestedSignedLanguage(basisSpoken, signedLanguage),
    });
  }

  @Action(SetSpokenLanguage)
  async setSpokenLanguage(
    {patchState, getState, dispatch}: StateContext<TranslateStateModel>,
    {language}: SetSpokenLanguage
  ): Promise<void> {
    saveSpokenLanguagePreference(language);
    const {signedLanguage} = getState();
    patchState({
      spokenLanguage: language,
      suggestedSignedLanguage: language ? this.computeSuggestedSignedLanguage(language, signedLanguage) : null,
    });

    // Load and apply language detection if selected
    if (!language) {
      const {spokenLanguageText} = getState();
      await this.detectLanguage(spokenLanguageText, patchState, getState);
    }

    dispatch([ChangeTranslation, SuggestAlternativeText]);
  }

  @Action(SetSignedLanguage)
  async setSignedLanguage(
    {patchState, getState, dispatch}: StateContext<TranslateStateModel>,
    {language}: SetSignedLanguage
  ): Promise<void> {
    this.hasExplicitSignedLanguage = true;
    saveSignedLanguagePreference(language);
    const {spokenLanguage, detectedLanguage} = getState();
    const basisSpoken = spokenLanguage ?? detectedLanguage;
    patchState({
      signedLanguage: language,
      suggestedSignedLanguage: this.computeSuggestedSignedLanguage(basisSpoken, language),
    });
    dispatch(ChangeTranslation);
  }

  @Action(SetSpokenLanguageText)
  async setSpokenLanguageText(
    {patchState, getState, dispatch}: StateContext<TranslateStateModel>,
    {text}: SetSpokenLanguageText
  ): Promise<void> {
    const {spokenLanguage, spokenToSigned} = getState();
    const trimmedText = text.trim();

    patchState({spokenLanguageText: text, normalizedSpokenLanguageText: null});

    if (!spokenToSigned) {
      return;
    }

    const detectLanguage = this.detectLanguage(trimmedText, patchState, getState);

    // Wait for language detection if language is not selected
    if (!spokenLanguage) {
      await detectLanguage;
    }

    // Get spoken language
    const {detectedLanguage} = getState();
    const assumedSpokenLanguage = spokenLanguage || detectedLanguage;
    patchState({spokenLanguageSentences: this.service.splitSpokenSentences(assumedSpokenLanguage, trimmedText)});

    dispatch(ChangeTranslation);
  }

  @Action(SuggestAlternativeText, {cancelUncompleted: true})
  suggestAlternativeText({patchState, getState}: StateContext<TranslateStateModel>) {
    const {spokenToSigned, spokenLanguageText, spokenLanguage, detectedLanguage} = getState();
    const trimmedText = spokenLanguageText.trim();
    if (!spokenToSigned || !trimmedText || spokenLanguage !== detectedLanguage) {
      return EMPTY;
    }

    if ('navigator' in globalThis && !navigator.onLine) {
      return EMPTY;
    }

    return this.service.normalizeSpokenLanguageText(spokenLanguage, trimmedText).pipe(
      filter(text => text !== trimmedText),
      tap(text => patchState({normalizedSpokenLanguageText: text}))
    );
  }

  @Action(DescribeSignWritingSign, {cancelUncompleted: true})
  describeSignWritingSign({patchState, getState}: StateContext<TranslateStateModel>, {fsw}: DescribeSignWritingSign) {
    if ('navigator' in globalThis && !navigator.onLine) {
      return EMPTY;
    }

    return this.service.describeSignWriting(fsw).pipe(
      catchError(e => of(e.message)),
      tap((description: string) => {
        const {signWriting} = getState();
        const newSignWriting = signWriting.map(s => {
          const obj: SignWritingObj = {...s};
          if (obj.fsw === fsw) {
            obj.description = description;
          }
          return obj;
        });
        patchState({signWriting: newSignWriting});
      })
    );
  }

  @Action(SetSignedLanguageVideo)
  async setSignedLanguageVideo(
    {patchState}: StateContext<TranslateStateModel>,
    {url}: SetSignedLanguageVideo
  ): Promise<void> {
    patchState({signedLanguageVideo: url});
  }

  @Action(SetSignWritingText)
  async setSignWritingText({patchState}: StateContext<TranslateStateModel>, {text}: SetSignWritingText): Promise<void> {
    // signNormalize only works after the SignWriting font is loaded
    await SignWritingService.loadFonts();
    await SignWritingService.cssLoaded();

    const signWritingTexts: string[] = await Promise.all(
      text.map(sign => {
        const box = sign.startsWith('M') ? sign : 'M500x500' + sign;
        return SignWritingService.normalizeFSW(box);
      })
    );
    const signWriting = signWritingTexts.map(fsw => ({fsw}));
    patchState({signWriting});
  }

  @Action(ChangeTranslation, {cancelUncompleted: true})
  changeTranslation({getState, patchState, dispatch}: StateContext<TranslateStateModel>): Observable<any> {
    const {
      spokenToSigned,
      spokenLanguage,
      signedLanguage,
      detectedLanguage,
      spokenLanguageText,
      spokenLanguageSentences,
    } = getState();
    if (spokenToSigned) {
      patchState({signedLanguageVideo: null, signWriting: null});

      const trimmedSpokenLanguageText = spokenLanguageText.trim();
      if (!trimmedSpokenLanguageText) {
        patchState({signedLanguagePose: null, signWriting: []});
      } else {
        const actualSpokenLanguage = spokenLanguage || detectedLanguage;
        const path = this.service.translateSpokenToSigned(
          trimmedSpokenLanguageText,
          actualSpokenLanguage,
          signedLanguage
        );
        patchState({signedLanguagePose: path});
        return this.swService
          .translateSpokenToSignWriting(
            trimmedSpokenLanguageText,
            spokenLanguageSentences,
            actualSpokenLanguage,
            signedLanguage
          )
          .pipe(tap(({text}) => dispatch(new SetSignWritingText(text.split(' ')))));
      }
    }

    return EMPTY;
  }

  @Action(UploadPoseFile)
  uploadPoseFile({getState, patchState}: StateContext<TranslateStateModel>, {url}: UploadPoseFile): void {
    const {spokenToSigned} = getState();
    if (spokenToSigned) {
      patchState({signedLanguagePose: url, signedLanguageVideo: initialState.signedLanguageVideo});
    }
  }

  @Action(CopySignedLanguageVideo)
  async copySignedLanguageVideo({getState}: StateContext<TranslateStateModel>): Promise<void> {
    const {signedLanguageVideo} = getState();

    const data = await fetch(signedLanguageVideo);
    const blob = await data.blob();
    try {
      const item = new ClipboardItem({[blob.type]: Promise.resolve(blob)});
      await navigator.clipboard.write([item]);
    } catch (e) {
      console.error(e);
      alert(`Copying "${blob.type}" on this device is not supported`);
    }
  }

  @Action(CopySpokenLanguageText)
  async copySpokenLanguageText({getState}: StateContext<TranslateStateModel>): Promise<void> {
    const {spokenLanguageText} = getState();

    try {
      await navigator.clipboard.writeText(spokenLanguageText);
    } catch (e) {
      console.error(e);
      alert(e.message);
    }
  }

  static buildShareUrl(state: TranslateStateModel): string {
    const params = new URLSearchParams({
      text: state.spokenLanguageText,
      spl: state.spokenLanguage ?? state.detectedLanguage ?? '',
      sil: state.signedLanguage,
    });
    return new URL(`watch?${params.toString()}`, document.baseURI).toString();
  }

  @Action(ShareSignedLanguageVideo)
  async shareSignedLanguageVideo({getState}: StateContext<TranslateStateModel>): Promise<void> {
    const state = getState();
    const watchUrl = TranslateState.buildShareUrl(state);
    const shareText = `Translated with Rylo Translate\n${watchUrl}`;

    const blob = this.frameCache.blob;
    if (!blob) return;
    const ext = blob.type.split('/').pop();
    const file = new File([blob], 'rylo-translate.' + ext, {type: blob.type});

    const files: File[] = [file];

    if ('canShare' in navigator && (navigator as any).canShare({files})) {
      await navigator.share({files, text: shareText} as ShareData);
    } else if ('share' in navigator) {
      await navigator.share({text: shareText, title: 'Rylo Translate', url: watchUrl});
    }
  }

  @Action(DownloadSignedLanguageVideo)
  async downloadSignedLanguageVideo({getState}: StateContext<TranslateStateModel>): Promise<void> {
    const {spokenLanguageText} = getState();

    const blob = this.frameCache.blob;
    if (!blob) return;
    const url = URL.createObjectURL(blob);

    const ext = '.' + blob.type.split('/').pop();
    const filename =
      encodeURIComponent(spokenLanguageText)
        .replaceAll('%20', '-')
        .slice(0, 250 - ext.length) + ext;

    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    try {
      a.click();
    } catch (e) {
      alert(`Downloading "${filename}" on this device is not supported`);
    }
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // Listen to pose estimation results from the pose store
  @Action(StoreFramePose)
  storePose({getState, patchState}: StateContext<TranslateStateModel>, {pose}: StoreFramePose): void {
    const {signedLanguagePose} = getState();
    const components = ['poseLandmarks', 'faceLandmarks', 'leftHandLandmarks', 'rightHandLandmarks'];
    const normalizedPoseFrame = this.poseService.normalizeHolistic(pose, components);

    // patchState({signedLanguagePose: normalizedPose});
  }
}
