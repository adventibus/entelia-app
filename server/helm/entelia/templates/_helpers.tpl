{{- define "entelia.labels" -}}
app.kubernetes.io/name: entelia, app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}
{{- define "entelia.image" -}}
image: "{{ .Values.image.repository }}:{{ .Values.image.tag | default .Chart.AppVersion }}"
imagePullPolicy: {{ .Values.image.pullPolicy }}
{{- end }}
{{- define "entelia.keys" -}}{{ .Values.existingKeys | default (printf "%s-keys" .Release.Name) }}{{- end }}
{{- define "entelia.pod" -}}
automountServiceAccountToken: false
{{- with .Values.imagePullSecrets }}
imagePullSecrets: {{ toYaml . | nindent 2 }}
{{- end }}
securityContext: {runAsNonRoot: true, runAsUser: 10001, runAsGroup: 10001, fsGroup: 10001, fsGroupChangePolicy: OnRootMismatch}
{{- end }}
{{- define "entelia.container" -}}
{allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: {drop: [ALL]}, seccompProfile: {type: RuntimeDefault}}
{{- end }}
{{- define "entelia.mounts" -}}
- {name: config, mountPath: /etc/entelia/deployment.yaml, subPath: deployment.yaml, readOnly: true}
- {name: secrets, mountPath: /etc/entelia/secrets, readOnly: true}
- {name: keys, mountPath: /var/lib/entelia/keys, readOnly: true}
- {name: run, mountPath: /run/entelia}
- {name: tmp, mountPath: /tmp}
{{- end }}
{{- define "entelia.volumes" -}}
- name: config
  configMap: {name: {{ .Release.Name }}-config}
- name: secrets
  secret: {secretName: {{ .Values.existingSecret | default "none" }}, optional: true, defaultMode: 0440}
- name: keys
  secret: {secretName: {{ include "entelia.keys" . }}, defaultMode: 0440}
- name: run
  emptyDir: {medium: Memory}
- name: tmp
  emptyDir: {}
{{- end }}
