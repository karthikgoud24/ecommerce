// Windows-only, local owner setup. Private fields use anonymous pipes,
// never process arguments, a web server, a hosted QR generator, or log files.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const start = String.raw`
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$inputData = [Console]::In.ReadToEnd() | ConvertFrom-Json
`
const dialog = String.raw`
$win = [Windows.Forms.Form]::new()
$win.Text='Karimnagar Fish Shop | Set up owner access'
$win.ClientSize=[Drawing.Size]::new(820,530)
$win.Font=[Drawing.Font]::new('Segoe UI',10)
$win.BackColor=[Drawing.Color]::FromArgb(245,249,248)
$win.ForeColor=[Drawing.Color]::FromArgb(16,48,49)
$win.StartPosition='CenterScreen'
$win.FormBorderStyle='FixedDialog'
$win.MaximizeBox=$false
$win.MinimizeBox=$true
$win.AutoScroll=$true
$win.AutoScaleMode='None'
$win.Width=[Math]::Min($win.Width, [Windows.Forms.Screen]::PrimaryScreen.WorkingArea.Width-20)
$win.Height=[Math]::Min($win.Height, [Windows.Forms.Screen]::PrimaryScreen.WorkingArea.Height-20)
function Add-OwnerControl($kind,$caption,$x,$y,$w,$h) {
  $control=New-Object ("System.Windows.Forms."+$kind)
  $control.Text=$caption
  $control.SetBounds($x,$y,$w,$h)
  $win.Controls.Add($control)
  return $control
}
$heading=Add-OwnerControl Label 'Set up your shop admin' 26 19 750 41
$heading.Font=[Drawing.Font]::new('Segoe UI',19,[Drawing.FontStyle]::Bold)
$null=Add-OwnerControl Label 'Karimnagar Fish Shop   /   Cloudflare   /   Private setup on this computer' 29 64 762 27
$null=Add-OwnerControl Label '1. Enter an email address you control' 30 111 416 24
$mail=Add-OwnerControl TextBox $inputData.email 32 137 420 32
$mail.MaxLength=254
$mail.Font=[Drawing.Font]::new('Segoe UI',12)
$null=Add-OwnerControl Label '2. Save the generated password in your password manager' 30 188 445 25
$pw=Add-OwnerControl TextBox $inputData.password 32 217 418 31
$pw.ReadOnly=$true
$pw.Font=[Drawing.Font]::new('Consolas',12)
$pw.UseSystemPasswordChar=$true
$show=Add-OwnerControl CheckBox 'Show password to select and copy' 31 252 420 25
$show.Add_CheckedChanged({$pw.UseSystemPasswordChar= -not $show.Checked})
$saved=Add-OwnerControl CheckBox 'I saved my password. It will not be shown again.' 31 282 430 28
$null=Add-OwnerControl Label '3. Scan this QR code on your phone' 486 111 322 24
$pic=Add-OwnerControl PictureBox '' 485 139 280 280
$stream=[IO.MemoryStream]::new([Convert]::FromBase64String($inputData.qr))
$pic.Image=[Drawing.Image]::FromStream($stream)
$pic.SizeMode='CenterImage'
$null=Add-OwnerControl Label 'In Google Authenticator, tap + and select Scan a QR code. Keep this QR code private.' 485 427 310 72
$null=Add-OwnerControl Label '4. Enter the six digits shown under Shop owner' 30 328 425 25
$digits=Add-OwnerControl TextBox '' 32 354 137 36
$digits.MaxLength=6
$digits.Font=[Drawing.Font]::new('Consolas',15)
$digits.TextAlign='Center'
$digits.UseSystemPasswordChar=$true
$null=Add-OwnerControl Label 'A fresh code appears every 30 seconds. No SMS is sent.' 184 349 270 51
$msg=Add-OwnerControl Label $inputData.notice 30 402 435 44
$msg.ForeColor=[Drawing.Color]::FromArgb(155,48,24)
$save=Add-OwnerControl Button 'Activate admin' 31 453 198 45
$save.FlatStyle='Flat'
$save.BackColor=[Drawing.Color]::FromArgb(10,82,75)
$save.ForeColor=[Drawing.Color]::White
$cancel=Add-OwnerControl Button 'Cancel' 244 453 100 45
$cancel.DialogResult='Cancel'
$win.CancelButton=$cancel
$save.Add_Click({
  if($mail.Text.Trim() -notmatch '^[^\s@]+@[^\s@]+\.[^\s@]+$'){$msg.Text='Check your email address.';return}
  if(-not $saved.Checked){$msg.Text='Save the password, then tick the confirmation.';return}
  if($digits.Text -notmatch '^[0-9]{6}$'){$msg.Text='Enter all six digits from your authenticator app.';return}
  $win.DialogResult='OK'
  $win.Close()
})
$win.Add_Shown({$win.Activate();$null=$mail.Focus()})
$timer=[Windows.Forms.Timer]::new()
$timer.Interval=[Math]::Max(1000,[int]$inputData.seconds*1000)
$timer.Add_Tick({$timer.Stop();$win.Close()})
try{
  if($inputData.test){
    if($pic.Image.Width -ne 280 -or $pw.Text.Length -lt 24 -or !$pw.ReadOnly){throw 'Invalid enrollment dialog'}
    [Console]::Write('ready')
  }else{
    $timer.Start()
    if($win.ShowDialog() -eq 'OK'){
      [Console]::Write((@{email=$mail.Text.Trim();code=$digits.Text}|ConvertTo-Json -Compress))
    }
  }
}finally{$timer.Dispose();$win.Dispose();$stream.Dispose()}
`
function desktop(body, payload, file) {
  const source = file ? ['-File', file] : ['-Command', start + body]
  const result = spawnSync('powershell.exe', ['-NoProfile', '-STA', '-NonInteractive', ...source], {
    encoding: 'utf8',
    input: JSON.stringify(payload),
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: payload.test ? 30000 : ((payload.seconds || 1200) + 30) * 1000,
    // SW_HIDE can hide the first WinForms window along with the console.
    windowsHide: Boolean(payload.test),
  })
  if (result.status !== 0) {
    console.error('Window process status', result.status, result.error?.code || result.signal)
    throw Error('Local form unavailable')
  }
  return result.stdout.trim()
}
export function enrollDialog(values, test, seconds = 1200) {
  return desktop(dialog, { ...values, test, seconds })
}
export function passwordDialog(password, test = false) {
  const file = fileURLToPath(new URL('./owner-password.ps1', import.meta.url))
  return desktop('', { password, test }, file)
}
export function notify(message, ok) {
  desktop(
    String.raw`
$icon=if($inputData.ok){'Information'}else{'Warning'}
$null=[Windows.Forms.MessageBox]::Show($inputData.message,'Karimnagar Fish Shop | Owner setup','OK',$icon)
`,
    { message, ok },
  )
}
